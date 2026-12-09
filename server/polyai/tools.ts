import {
  createControlCapabilityProvider,
  getFinancialToolDefinitions,
  type PolyFunctionTool,
} from "../agent/toolRegistry.js";

export type { PolyFunctionTool };

/**
 * Returns the full static set of default JARVIS tool definitions (financial + control).
 * For runtime capability-gated tool advertisement, use `ToolRegistry.getPolyTools()`
 * from `server/agent/toolRegistry.ts`.
 */
export function getJarvisTools(): PolyFunctionTool[] {
  return [
    ...getFinancialToolDefinitions(),
    ...createControlCapabilityProvider()
      .getTools()
      .map((t) => t.definition),
  ];
}
