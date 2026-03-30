import http from "k6/http";
import { check, sleep } from "k6";

const baseUrl = __ENV.BASE_URL || "http://localhost:8080";
const token = __ENV.TOKEN;
const organizationId = __ENV.ORG_ID;

if (!token || !organizationId) {
  throw new Error("TOKEN and ORG_ID environment variables are required.");
}

const payloadText =
  "event_id,level,message\n1,info,platform healthy\n2,warn,latency elevated\n3,error,timeout observed\n";

export const options = {
  scenarios: {
    upload_spike: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 25 },
        { duration: "45s", target: 25 },
        { duration: "30s", target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.03"],
    http_req_duration: ["p(95)<3000"],
  },
};

export default function () {
  const file = http.file(payloadText, "load-test-events.csv", "text/csv");
  const response = http.post(
    `${baseUrl}/v1/organizations/${organizationId}/documents/upload`,
    { file },
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  check(response, {
    "upload accepted": (res) => res.status === 202,
  });

  sleep(1);
}
