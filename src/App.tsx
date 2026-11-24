import { useService } from "@artisansdk/architect/react";
import { Workbench } from "@artisansdk/workbench";
import { Shell } from "@artisansdk/workbench/react";
import { components } from "./app/Workbench/components";

export default function App() {
  const workbench = useService(Workbench);

  return (
    <div className="flex h-dvh min-w-[560px] flex-col bg-background text-foreground">
      <a className="skip-link" href="#workspace">Skip to workspace</a>
      <div className="min-h-0 flex-1">
        <Shell workbench={workbench} variant="modern" sidebars={1} mobile={false} components={components} />
      </div>
    </div>
  );
}
