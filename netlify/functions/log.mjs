import { serve } from "../shared/blobs.mjs";
import { handleLog } from "../shared/core.mjs";
export default (req, context) => serve(req, handleLog, context);
