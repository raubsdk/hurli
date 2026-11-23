import { useWorkbench } from "@artisansdk/workbench/react";
import { WorkbenchDialog } from "./Components/WorkbenchDialog";

export function ModalHost() {
  const workbench = useWorkbench();
  const modal = workbench.activeModalId ? workbench.getModal(workbench.activeModalId) : undefined;
  return modal ? <WorkbenchDialog key={modal.id} modal={modal} /> : null;
}
