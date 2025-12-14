/**
 * Cloudflare Worker: Copilot Issue Assigner
 * 
 * This worker receives webhook requests from GitHub Actions and assigns
 * GitHub issues to Copilot coding agent using an OAuth token.
 * 
 * Environment Variables (set in Cloudflare dashboard):
 * - GITHUB_OAUTH_TOKEN: Your GitHub OAuth token with repo scope
 * - WEBHOOK_SECRET: Secret to verify webhook requests
 */

export default {
  async fetch(request, env, ctx) {
    // Only accept POST requests
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    // Verify the webhook secret (check both header formats)
    const webhookSecret = request.headers.get('X-Webhook-Secret') || 
                          request.headers.get('Authorization')?.replace('Bearer ', '');
    
    if (!webhookSecret || webhookSecret !== env.WEBHOOK_SECRET) {
      return new Response('Unauthorized', { status: 401 });
    }

    try {
      const body = await request.json();
      const { owner, repo, issue_number } = body;

      if (!owner || !repo || !issue_number) {
        return new Response(
          JSON.stringify({ error: 'Missing required fields: owner, repo, issue_number' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      console.log(`Assigning issue #${issue_number} in ${owner}/${repo} to Copilot...`);

      // Step 1: Get the Copilot agent ID using suggestedActors
      const suggestedActorsQuery = `
        query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            id
            suggestedActors(capabilities: [CAN_BE_ASSIGNED], first: 100) {
              nodes {
                login
                __typename
                ... on Bot {
                  id
                }
                ... on User {
                  id
                }
              }
            }
          }
        }
      `;

      const actorsResponse = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_OAUTH_TOKEN}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Copilot-Assigner-Worker'
        },
        body: JSON.stringify({
          query: suggestedActorsQuery,
          variables: { owner, repo }
        })
      });

      const actorsData = await actorsResponse.json();
      
      if (actorsData.errors) {
        return new Response(
          JSON.stringify({ error: 'GraphQL error', details: actorsData.errors }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const actors = actorsData.data.repository.suggestedActors.nodes;
      const copilotAgent = actors.find(actor => actor.login === 'copilot-swe-agent');

      if (!copilotAgent) {
        return new Response(
          JSON.stringify({ 
            error: 'Copilot agent not found',
            available_actors: actors.map(a => a.login)
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }

      console.log(`Found Copilot agent: ${copilotAgent.login} (ID: ${copilotAgent.id})`);

      // Step 2: Get the issue's GraphQL ID
      const issueQuery = `
        query($owner: String!, $repo: String!, $number: Int!) {
          repository(owner: $owner, name: $repo) {
            issue(number: $number) {
              id
              title
            }
          }
        }
      `;

      const issueResponse = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_OAUTH_TOKEN}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Copilot-Assigner-Worker'
        },
        body: JSON.stringify({
          query: issueQuery,
          variables: { owner, repo, number: parseInt(issue_number) }
        })
      });

      const issueData = await issueResponse.json();
      
      if (issueData.errors) {
        return new Response(
          JSON.stringify({ error: 'Failed to get issue', details: issueData.errors }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const issueId = issueData.data.repository.issue.id;
      console.log(`Issue ID: ${issueId}`);

      // Step 3: Assign the issue to Copilot
      const assignMutation = `
        mutation($issueId: ID!, $actorIds: [ID!]!) {
          replaceActorsForAssignable(input: {assignableId: $issueId, actorIds: $actorIds}) {
            assignable {
              ... on Issue {
                id
                title
                assignees(first: 10) {
                  nodes {
                    login
                  }
                }
              }
            }
          }
        }
      `;

      const assignResponse = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_OAUTH_TOKEN}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Copilot-Assigner-Worker'
        },
        body: JSON.stringify({
          query: assignMutation,
          variables: { issueId, actorIds: [copilotAgent.id] }
        })
      });

      const assignData = await assignResponse.json();

      if (assignData.errors) {
        return new Response(
          JSON.stringify({ error: 'Failed to assign issue', details: assignData.errors }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const assignees = assignData.data.replaceActorsForAssignable.assignable.assignees.nodes;
      
      return new Response(
        JSON.stringify({
          success: true,
          message: `Issue #${issue_number} assigned to Copilot`,
          assignees: assignees.map(a => a.login)
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    } catch (error) {
      console.error('Error:', error);
      return new Response(
        JSON.stringify({ error: 'Internal server error', details: error.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }
};
