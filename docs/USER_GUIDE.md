# Investigate a checkout failure

## Start with the replay

Open [the synthetic demo](http://localhost:3000/demo) after [local setup](../README.md#local-development-setup), or [watch the recording](walkthrough.webm).

1. Select **Trigger failure**. The timeline shows three checkout errors after a staging deployment. The shared fingerprint groups them into one incident.
2. Choose **Investigate**. Select E1, E2 or E3 to inspect the events behind the simulated hypothesis. A nearby release is a lead. Its timing alone cannot establish the cause.
3. Choose **Test broken configuration**. Missing settings produce a 503 instead of the expected 200.
4. Select **Check corrected configuration**. The same validator now accepts the synthetic settings. This checks the configuration format only.
5. **Reset demo** clears the tab. Reloading or waiting 15 minutes also clears it. The API permits 30 requests per minute per client IP on each public demo endpoint.

## Run the database-backed workflow

1. Open [the workspace](http://localhost:3000/app), create an account and complete onboarding. Save the one-time ingestion key if you want to instrument a service. A lost key can be rotated from **API keys**.
2. In **Incidents**, select **Trigger synthetic failure**. The background worker groups events and updates the incident list. Select the incident to see the event timeline and recent deployment. Use severity and status filters to narrow the list. Older and newer pages use signed cursors. Select **Return to live incidents** to restore the unfiltered stream.
3. Select **Investigate with evidence**. The worker saves the evidence before calling the provider. Open the individual evidence entries and compare their identifiers with the cited references. The default provider simulates the analysis. A queued investigation can be cancelled. Eligible failed investigations allow up to three manual retries.
4. Select **Run failure check**. The registered test expects a controlled 503, so a passed assertion means it reproduced the known failure. Select **Run recovery check** to execute the separate database probe. A passed recovery assertion means the sample checkout succeeded. A failed assertion means the response differed from expectations. An error or timeout means the runner could not complete the test.
5. Open **Activity** to see hourly counts and queue status. Open **Hourly counts** for the accessible table. The activity view refreshes every 30 seconds. The current UTC hour is partial.
6. Use **Export investigation** on a terminal investigation to save its current evidence and findings as JSON. Owners can select **Delete investigation** and confirm deletion. This permanently removes that investigation and its saved evidence and hypotheses. Original events, independent verification results and the audit record remain subject to their own retention rules.

## Team access and account recovery

- Owners and administrators can invite collaborators through **Access**. An owner can grant administrator access. When email is disabled or submission fails, copy the one-time link and share it only with the intended recipient. The recipient must sign in with the matching email within seven days.
- Viewers have read-only incident access. A member can request investigations and registered checks. Only owners can delete an investigation. Administrators and owners can export the visible audit rows from **Audit**.
- When email delivery is configured, select **Forgot password?** on the sign-in form. Use the emailed link within 30 minutes. Choose a 12 to 128 character password and sign in again on each device.
- Workspace links include [Activity](http://localhost:3000/app#activity), [Resources](http://localhost:3000/app#resources), [API keys](http://localhost:3000/app#keys), [Access](http://localhost:3000/app#access) and [Audit](http://localhost:3000/app#audit). Permissions are checked by the API. Links open in the current workspace context.
