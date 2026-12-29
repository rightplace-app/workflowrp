// The steps a person can add: what the language brings. Nothing is looked up or
// installed. The list lies in the copied RobinPath source; it is taken from
// there alone, because the code around it is large and only fetched for code.
import nativeModules from "../vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json";
import { makeCatalog, type Catalog, type Modules } from "../canvas/model/catalog.ts";

let made: Catalog | undefined;
export const stepCatalog = (): Catalog => (made ??= makeCatalog(nativeModules as Modules));
