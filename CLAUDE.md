# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Cloudflare Worker that assigns GitHub issues to the Copilot coding agent (`copilot-swe-agent`) using OAuth authentication. This exists because GitHub's Copilot coding agent can only be assigned via OAuth-authenticated user sessions—PATs and GitHub Apps cannot see it as an assignable actor.

## Commands

```bash
npm run dev      # Start local development server (wrangler dev)
npm run deploy   # Deploy to Cloudflare Workers
npm run tail     # Stream live logs from deployed worker
```

## Architecture

Single-file Worker (`src/index.js`) that:
1. Accepts POST requests with `{owner, repo, issue_number}`
2. Validates webhook secret via `X-Webhook-Secret` header or `Authorization: Bearer` header
3. Uses GitHub GraphQL API to:
   - Query `suggestedActors` to find `copilot-swe-agent` bot ID
   - Get the issue's GraphQL ID
   - Execute `replaceActorsForAssignable` mutation to assign

## Secrets Management

Secrets are stored in Cloudflare Workers (not in code):
```bash
wrangler secret put GITHUB_OAUTH_TOKEN  # GitHub OAuth token with repo scope
wrangler secret put WEBHOOK_SECRET       # Webhook verification secret
```

Accessed at runtime via `env.GITHUB_OAUTH_TOKEN` and `env.WEBHOOK_SECRET`.
