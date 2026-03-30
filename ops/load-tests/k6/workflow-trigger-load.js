import http from "k6/http";
import { check, sleep } from "k6";

const baseUrl = __ENV.BASE_URL || "http://localhost:8080";
const token = __ENV.TOKEN;
const organizationId = __ENV.ORG_ID;
const workflowId = __ENV.WORKFLOW_ID;

if (!token || !organizationId || !workflowId) {
  throw new Error("TOKEN, ORG_ID, and WORKFLOW_ID environment variables are required.");
}

export const options = {
  vus: Number(__ENV.VUS || 15),
  duration: __ENV.DURATION || "2m",
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<1500"],
  },
};

export default function () {
  const response = http.post(
    `${baseUrl}/v1/organizations/${organizationId}/workflows/${workflowId}/trigger`,
    JSON.stringify({
      payload: {
        source: "k6",
        runAt: new Date().toISOString(),
      },
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    },
  );

  check(response, {
    "trigger accepted": (res) => res.status === 202,
  });

  sleep(0.5);
}
