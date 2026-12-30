import { serve } from "../shared/blobs.mjs";
import { handlePlan } from "../shared/plan.mjs";
export default (req, context) => serve(req, handlePlan, context);
