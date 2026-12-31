# ADR 0001: Hosting on Vercel, Railway and Supabase

- Status: accepted
- Date: 2026-12-16
- Bible: §24.2, §24.13, §25.2 (AWS Mumbai, ECS Fargate, CloudFront)

## Context

The bible assumes AWS in ap-south-1 (Mumbai), with a DR copy in ap-south-2. The team will use managed platforms instead.

## Decision

| Part | Bible | Gallery OS |
|---|---|---|
| Web, console, admin | ECS + CloudFront | Vercel, functions pinned to `bom1` (Mumbai) |
| API, worker | ECS Fargate | Railway, **Singapore** (Railway has no India region) |
| Database, auth | RDS PostgreSQL, OIDC provider | Supabase, Mumbai (`ap-south-1`) |
| Queues and cache | ElastiCache | Redis on Railway |
| Edge protection | CloudFront + WAF | Cloudflare in front of the API |

## Consequences

- Every API to database round trip crosses Singapore to Mumbai (about 30 to 40 ms). Endpoints keep to one transaction and few queries; avoid N+1.
- Application logs leave India. CERT-In requires 180 days of logs kept in India, so logs are shipped to storage in India and kept for 180 days. This must be in place before any gallery goes live.
- Railway cannot block outbound traffic, so the PDF renderer gets only data passed in to it and never fetches URLs taken from documents.
- DR follows Supabase backups and point-in-time recovery, not a second AWS region. Supabase keeps 28 days at most, not 35, so weekly copies are kept outside it. Restores are tested every quarter ([runbook](../runbooks/backup-and-restore.md)).
