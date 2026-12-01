// zod for the console, with its JIT off (PW-100). zod 4 probes `new Function("")` to compile
// validators; the console's CSP allows no eval, so the probe would be refused and reported on
// every page. Importing zod through here sets jitless before any schema is built.
import { config, z } from "zod";

config({ jitless: true });

export { z };
