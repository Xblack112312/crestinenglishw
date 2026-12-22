import { serve } from "inngest/next";

import { inngest } from "@/lib/inngest/client";
import { billingFunctions } from "@/lib/inngest/functions/billing";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: billingFunctions,
});