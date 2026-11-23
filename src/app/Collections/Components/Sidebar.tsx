import { useState } from "react";
import { ToolPane, useWorkbench, type SidebarProps } from "@artisansdk/workbench/react";
import { Panel } from "react-resizable-panels";

const widthKey = "hurli.sidebarWidth";

// The workbench owns the Group around this panel, so the panel keeps its own width as a local preference.
function savedWidth(): number {
  try {
    const width = Number(localStorage.getItem(widthKey));
    return width >= 200 ? width : 260;
  } catch {
    return 260;
  }
}

export function Sidebar({ target }: SidebarProps) {
  const workbench = useWorkbench();
  const tool = workbench.getTool("collections");
  const [width] = useState(savedWidth);

  if (target !== "primary" || !tool) return null;

  // Collections is a permanent filesystem pane, independent of the active screen/tool.
  return (
    <Panel
      id="wb-sidebar-primary"
      className="wb-sidebar wb-sidebar-primary"
      aria-label="Collections"
      defaultSize={width}
      minSize={200}
      maxSize="45%"
      onResize={({ inPixels }) => {
        try { localStorage.setItem(widthKey, String(Math.round(inPixels))); } catch { /* the width lasts this session */ }
      }}
    >
      <ToolPane tool={tool} focused />
    </Panel>
  );
}
