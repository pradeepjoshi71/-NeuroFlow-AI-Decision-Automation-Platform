# Incident Severity Playbook

## Severity Levels

### SEV-1

- full production outage
- data loss risk or confirmed security event
- mitigation target: immediate, 24x7 response

### SEV-2

- major feature outage for significant tenant segment
- degraded query/workflow reliability with high customer impact
- mitigation target: within 1 hour

### SEV-3

- partial degradation with workaround available
- non-critical service instability
- mitigation target: same business day

### SEV-4

- low-impact bugs or internal tooling degradation
- mitigation target: planned backlog window

## Response Steps

1. Declare incident and assign incident commander.
2. Capture timeline in incident channel/doc.
3. Contain blast radius (traffic shift, rollback, feature flag, rate limit).
4. Validate recovery with synthetic and real endpoint checks.
5. Publish customer/internal status updates.
6. Run postmortem within 48 hours for SEV-1/SEV-2.
