import http from "k6/http";
import { check, sleep } from "k6";

const baseUrl = __ENV.BASE_URL || "http://localhost:8080";
const token = __ENV.TOKEN;
const organizationId = __ENV.ORG_ID;

if (!token || !organizationId) {
  throw new Error("TOKEN and ORG_ID environment variables are required.");
}

export const options = {
  vus: Number(__ENV.VUS || 20),
  duration: __ENV.DURATION || "2m",
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<4000"],
  },
};

export default function () {
  const response = http.post(
    `${baseUrl}/v1/organizations/${organizationId}/query`,
    JSON.stringify({
      question: "Summarize the latest risk signals from uploaded documents.",
      top_k: 4,
      filters: {},
      include_debug: false,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    },
  );

  check(response, {
    "query returned success": (res) => res.status === 200,
    "query has answer": (res) => {
      if (res.status !== 200) {
        return false;
      }
      const parsed = res.json();
      return Boolean(parsed && parsed.answer);
    },
  });

  sleep(1);
}
