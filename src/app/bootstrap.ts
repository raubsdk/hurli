import { Application } from "@artisansdk/architect";
import { Provider as Workbench } from "./Workbench/Provider";
import { Provider as Editor } from "./Editor/Provider";
import { Provider as Collections } from "./Collections/Provider";
import { Provider as Environments } from "./Environments/Provider";
import { Provider as Execution } from "./Execution/Provider";
import { Provider as Preferences } from "./Preferences/Provider";
import { Provider as Workspace } from "./Workspace/Provider";

export const app = Application.configure({
    config: { 
        app: { 
            name: "Hurli" 
        } 
    }})
    .use(Preferences) 
    .use(Workbench)
    .use(Editor)
    .use(Collections)
    .use(Environments)
    .use(Execution)
    .use(Workspace)
