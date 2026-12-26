# PetTrail: instructions for coding agents

This file is the only place for project instructions. `CLAUDE.md` just imports it; add rules here, not there.

## Before any screen or UI work
Read and follow the design language: @docs/design.md (if your tool does not expand that line, open `docs/design.md`).

- Use the shared tokens and components in `ui/` (task U0). Do not add colours, fonts or component styles of your own.
- If a screen needs something the design does not cover, propose a change to `docs/design.md` in the same pull request and say so.
- Attach a 390 px wide screenshot to every screen pull request.

## Where things are
- Plan and decisions: `docs/poc-plan.md`
- Claimable tasks and how to claim one: `docs/poc-tasks.md`
- Requirements: `docs/requirments.md`

## Rules
- This repository is public. Never commit secrets or `.env`. Never add contributors' real names; use C1 to C7.
- Test data only. No real people's personal data.
- No model names in application code; models are set in `config/models.json`.
- Change only the paths your task owns. Until launch, the coordinating agent may merge reviewed, passing pull requests, including into `main`.
