import { cloudflareFetch } from "./cloudflare-fetch.js";
import { createWorker } from "./worker.js";

export default createWorker(cloudflareFetch((request) => fetch(request)));
