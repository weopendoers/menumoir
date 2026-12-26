# AI usage and cost

Open **Settings → AI → Usage & cost**. Each journal has its own monthly history. Use the arrows for previous months, choose a breakdown and expand a row for counts and the average per priced request. Request details show the time in UTC, the effective model, thinking level, outcome and saved rates. Monthly totals use the local calendar day when the request began. Earlier versions did not collect this history.

## What gets counted

- Food logging covers new estimates and reanalysis. Follow-ups, target suggestions, Chat, API tests and each Yummary period have separate rows. Manual and automatic reports show their trigger in the details.
- Menumoir records one attempt before generation. Chat sends directly unless Maximum Privacy is on. When a review opens, canceling it creates no usage row. Stream events, background retrievals, cleanup and Drive retries do not start new attempts. Stopping, disconnecting or rejecting an invalid answer can still incur charges. When final usage is unavailable, the record remains unpriced. A pending attempt after reopening is never automatically resent by the meter.
- Input includes cached reads and cache writes. Output includes reasoning. Gemini reports thoughts separately, so Menumoir adds them to visible output or uses total minus input when available. Reasoning appears separately for reference and never increases the total twice.
- A dash means unavailable. An asterisk marks a partial total. Missing cache details use regular input prices. A complete month-to-date estimate projects the daily average over the full month, including the current partial day. VIP shows equivalent list value separately.

## Rough cost before sending

**Review before sending** shows a rough amount for personal keys. It is the most that your last five finished requests of the same kind cost, with the same model and thinking level, at today's rates. Without any, Menumoir uses the length of the text, the number of photos and the reply limit at standard prices, which is usually more than the real cost. Menumoir sends photos at up to 1,600 pixels per side. For OpenAI it counts 3,000 tokens per photo, which is 50 × 50 patches at 1.2 tokens under the [OpenAI image rules](https://developers.openai.com/api/docs/guides/images-vision). For Gemini it counts the default 1,120 tokens under the [Gemini image rules](https://ai.google.dev/gemini-api/docs/media-resolution). Both were checked December 25, 2026. The OpenAI table does not list every model offered here by name. All current models in it use the same rule. VIP requests show none. The amount covers one request, stays on this device and never changes what is sent.

## Response repair

**Settings → AI → Response repair** defaults to free local fixes. Enabling paid repair applies to this journal in this browser, including VIP requests and scheduled Yummary. The original request, **Reformat** and **Retry** each have their own row under the original feature. Budget checks run before each generation. A failed generation may still be billed. A completed reformat can mean the formatter determined there was too little usable content.

For on-demand requests, **Reformat reply** and **Retry original request** each require confirmation by default. Check **Don’t ask again** and choose **Send** to skip future reviews for that step across features. Each step can incur an extra charge or use VIP quota without another prompt. Restore either review under **Settings → AI → Review before sending**. Approved schedules can run both steps without individual reviews.

1. If a completed, nonempty reply fails validation, GPT 6 Luna or Gemini 3.5 Flash-Lite at low thinking level receives that reply and a fixed formatting task through the same provider. The reply may contain private details. The app excludes the original prompt and images from this step. VIP repair passes the reply text through the requesting member’s browser. The usage log excludes that text.
2. Only an explicit unusable verdict with no result allows one retry of the full original request, including selected photos, with the original model and effort. An invalid reformatted result, timeout, missing output, provider refusal or interrupted generation stops the sequence. A scheduled report keeps its original reservation.

This feature excludes Chat and API tests. Turn it off to stop further paid recovery attempts. A request already sent may still be charged.

## Prices

The [price table](../src/usage.mjs) uses standard paid API rates checked December 23, 2026. Sources are [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) and [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing). The meter has no billing account access. Taxes, credits, free tiers, special contracts, provider rounding and later price changes may affect actual invoices.

Each completed attempt stores its own USD rates per million tokens. Multiply ordinary input, cached reads, cache writes and output by their respective rates, add the four products and divide by one million. Ordinary input excludes both cache categories. Standard OpenAI pricing here assumes the default cache duration. Above 272,000 input tokens, input rates double and output rates increase by half. The Gemini 3.8 Flash promotion ends at the January 1, 2027 UTC boundary in the app. To update pricing, change the table for future requests and update the boundary tests. Historical totals use saved rates.

A fictional GPT 6.2 Sol request with 1,200 input tokens including 400 cached reads and 200 writes, plus 950 output including 550 reasoning, uses 2,150 tokens. Its estimated cost is $0.01124.

## Monthly budget

A blank or zero budget leaves controls off. Enter a positive USD amount and choose alerts at 50%, 80% and 100%. The default action only notifies you inside the journal. You can pause automatic AI or all personal requests at the limit. VIP remains available. Only known personal costs count. The next month starts a new total.

A request can cross the limit. While Drive catches up, manual AI uses the budget and usage available in this browser. Sync first if recent spending on another device could affect your decision. Concurrent requests, missing costs, offline devices, delayed sync and older clients can also exceed it. Automatic reports may catch up when spending resumes. Resolve conflicting offline budget edits by saving a reviewed budget. Until then personal requests pause on updated clients. Use provider controls for account-wide limits.

## Privacy and recovery

The encrypted journal holds local request IDs, time, feature, automatic or on-demand trigger, provider, VIP status, model, effort, outcome, counts, rates and budget settings. This includes metadata for temporary chats. Usage records exclude messages, meals, goals, photos, API keys, provider response IDs and error text. Clearing chat history leaves usage records intact. Drive journals sync this metadata encrypted. Encrypted backups and readable JSON include it. Meal CSV excludes it. No separate analytics service receives the log.

Update every device before relying on budgets or feature choices. Older clients ignore inactive metadata, may overwrite model overrides and cannot enforce spending limits. A selective Yummary schedule appears off to those clients.

Run `node --test test/{ai-features,token-usage,usage,usage-panel,structured-json,response-repair}.test.mjs` with Node 24.13 and Bash or Zsh. The tests use synthetic data and mocked services.
