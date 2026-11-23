import { useService } from "@artisansdk/architect/react";
import { Workbench } from "@artisansdk/workbench";
import { Shell } from "@artisansdk/workbench/react";
import { Search } from "lucide-react";
import { components } from "./app/Workbench/components";

const commandKey = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

export default function App() {
  const workbench = useService(Workbench);

  return (
    <div className="flex h-dvh min-w-[560px] flex-col bg-background text-foreground">
      <a className="skip-link" href="#workspace">Skip to workspace</a>
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <span className="text-sm font-semibold tracking-tight">Hurli</span>
        <button type="button" className="command-trigger" onClick={() => workbench.openModal("commands")}>
          <Search size={15} aria-hidden="true" />
          Commands
          <kbd aria-hidden="true" className="inline-flex items-center gap-1 self-center text-base leading-none text-muted">
            <span>{commandKey}</span><span className="text-xs">+</span><span>K</span>
          </kbd>
        </button>
      </header>
      <div className="min-h-0 flex-1">
        <Shell workbench={workbench} variant="modern" sidebars={1} mobile={false} components={components} />
      </div>
    </div>
  );
}
