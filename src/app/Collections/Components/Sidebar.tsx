import { ToolPane, useWorkbench, type SidebarProps } from "@artisansdk/workbench/react";
import { Panel } from "react-resizable-panels";

export function Sidebar({ target }: SidebarProps) {
  const workbench = useWorkbench();
  const tool = workbench.getTool("collections");

  if (target !== "primary" || !tool) return null;

  // Collections is a permanent filesystem pane, independent of the active screen/tool.
  return (
    <Panel
      id="wb-sidebar-primary"
      className="wb-sidebar wb-sidebar-primary"
      aria-label="Collections"
      defaultSize={260}
      minSize={200}
      maxSize="45%"
    >
      <ToolPane tool={tool} focused />
    </Panel>
  );
}
