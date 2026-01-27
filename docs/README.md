# Docs Index

This folder documents the architecture and agent control plan for Bret Browser.

## System Design 2.0 (OpenCode Inspired)
> Detailed design documents incorporating patterns from the @opencode project (Sessions, Tooling, Context).

- [Architecture & Agents](system_design/architecture_and_agents.md): Multi-agent hierarchy and Session management.
- [Session Management](system_design/session_management.md): Session lifecycle, storage, and tab binding.
- [Context Engineering](system_design/context_engineering_guide.md): Compaction, Diffing, and Token optimization.
- [Tool Protocol](system_design/tool_management_protocol.md): Tool registration, schema, and safety levels.
- [Data Contract](system_design/data_contract.md): JSON payloads for Local <-> LiteAgent communication.
- [Memory Management](system_design/memory_management.md): File-based long-term memory strategy.
- [Orchestrator Migration](system_design/orchestrator_migration_plan.md): Plan to move orchestration to Main Process.
- [Development Plan](system_design/development_plan.md): Step-by-step implementation roadmap.
- [LiteAgent Setup](system_design/liteagent_setup_guide.md): **(Crucial)** Configuration guide for the 3rd-party orchestrator.

## Core docs
- architecture.md: baseline architecture and responsibilities
- advanced_architecture.md: phase 2 ideas (multi-agent, atlas, etc.)
- agent_control_improvement_plan.md: ID-based DOM control strategy
- agent_orchestrator_hybrid_plan.md: orchestrator + planner flow
- agent_symstem_promt.md: prompt policy for deterministic tool use
- agent_tools_schema.json: tool schema for planner integration

## Added planning docs (inspired by browser-use patterns)
- agent_runtime.md: agent loop, state, and action result contracts
- dom_distillation_spec.md: DOM extraction and serialization pipeline
- browser_event_watchdogs.md: event-driven action handling and watchdogs
- agent_improvement_master_plan.md: unified roadmap and step-by-step plan