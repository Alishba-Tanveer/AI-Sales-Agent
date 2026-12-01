## Latest Updates & Improvements

### 1. Find Opportunities – Search Improvements

Improved the Find Opportunities module to provide more relevant job results and accurate keyword matching.

- **Whole-word keyword matching:** Jobs must contain the actual keyword. Singular and plural forms are treated as equivalent, while unrelated words are excluded. For example, `Product` matches `Products`, but not `Production` or `Productive`.
- **Accurate matching:** Short keywords such as `AI` no longer match unrelated words like `Aim` or `Air`.
- **Improved ranking:** Jobs matching more of the user's keywords receive higher priority. Relevant jobs appear before jobs with weaker keyword matches.
- **Search limit:** Each search returns a maximum of 20 results, ranked by relevance.
- **Advanced filters:** Added and verified job type, posted-within, minimum keyword match, Any/All keyword matching, and source filters.
- **Accurate job dates:** Jobs without a publication date no longer receive an automatically generated date.
- **Improved job type detection:** Employment type is determined from the job portal's employment type and job title rather than the entire description.
- **Dismissed jobs:** Dismissed opportunities remain excluded from subsequent searches.
- **Business-specific search:** Search keywords and suggestions are generated from the user's business profile, including industry, services, target industries, and target job titles.
- **Company website search:** Added a web search source for company websites to improve opportunity discovery in industries that are not well covered by technology-focused job boards.

### 2. Business Profile Integration

Introduced a centralized `business-profile.ts` helper to ensure the application consistently uses the business information configured during onboarding or in Settings.

The business profile is now used across:

- Find Opportunities
- LinkedIn Profile Optimizer
- LinkedIn Content Engine
- News discovery and screening
- Video script generation and regeneration
- Opportunity relevance scoring

#### Profile Optimizer

- Uses the business profile as the primary source of the user's industry and niche.
- Uses uploaded profile information only for genuine personal details, tone, and existing credentials.
- Prevents unrelated profile content from influencing business-specific suggestions.
- Removes irrelevant Skills, About, and Experience content when it does not match the configured business.
- Displays read-only niche information sourced from Settings → Business.

#### Content and News

- News searches are based on the configured industry and services.
- News screening filters out stories unrelated to the user's business.
- Script generation and regeneration use the same business context.
- Irrelevant news receives a low relevance score and is excluded from content suggestions.

#### Find Opportunities

- Keywords are automatically populated from the business profile.
- Keyword suggestion chips reflect the user's industry and services.
- Business profile changes refresh the default keywords on the next visit.
- Manually edited keywords are preserved.
- Previously saved technology-specific browser filters are discarded.
- Opportunity scoring considers the configured industry and target industries.
- Updated placeholder text is industry-neutral.

### 3. LinkedIn Profile Optimizer Improvements

Improved LinkedIn suggestions to ensure they remain professional, relevant, and consistent with the user's business.

- **Headline:** Prevents the user's name or automatically generated company names based on their name from appearing in suggestions.
- **Bracket removal:** Suggestions no longer contain placeholder text enclosed in square brackets.
- **Experience filtering:** Only experience relevant to the configured business keywords is displayed.
- **Previous Experience section:** Removed the unnecessary generic Previous Experience section.
- **Experience cleanup:** Matching roles are organized and rewritten into clearer professional descriptions.
- **AI-enhanced wording:** Uses the configured AI provider to improve experience descriptions when an AI key is available.
- **Fallback experience:** If no relevant experience is found, the optimizer generates one entry describing the user's current work.

### 4. Analytics Dashboard Improvements

Improved the Analytics dashboard's empty-state behavior.

- Removed the separate "Not enough data yet" message.
- Preserved the original dashboard layout even when no analytics data is available.
- Displays zero values for metrics when there is no activity.
- Keeps charts, funnel bars, and dashboard sections visible.
- Supports exporting analytics data even when the dataset is empty.

### 5. Team Invitation Email Improvements

Improved team invitation email delivery, particularly for production environments.

#### Configuration

Required environment variables include:

```env
WEB_URL=https://your-frontend-domain.com

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-gmail-app-password
```

Alternatively, configure Resend:

```env
RESEND_API_KEY=your-resend-api-key
MAIL_FROM=Your Company <verified-email@your-domain.com>
```

The Team page now displays the exact email delivery error when an invitation fails.

### 6. Search Debouncing

Introduced a reusable `use-debounced-value.ts` hook to reduce unnecessary search requests and improve performance.

| Search Component     | Debounce Delay |
| -------------------- | -------------: |
| Leads                |         400 ms |
| Inbox                |         400 ms |
| LinkedIn Connections |         300 ms |
| Top Bar Search       |         250 ms |

- Search requests are triggered after the user stops typing.
- Reduces unnecessary API calls during rapid typing.
- Top bar search uses the latest typed query when Enter is pressed immediately.
- Find Opportunities keyword input continues to support Enter, comma, and blur for adding keywords.

### 7. Frontend Request Protection

Implemented request protection in `lib/api.ts` to prevent repeated requests caused by rapid clicks or duplicate submissions.

#### Duplicate Request Blocking

- Identical write requests are deduplicated while the original request is still running.
- Multiple clicks share the same pending request instead of sending duplicate API calls.
- Helps prevent repeated login, signup, and other write operations.

- Displays a clear message when the limit is reached.
- Background refreshes, notifications, and logout are excluded from the frontend attempt limits.

### 8. Backend Rate Limiting

Added a new `rate-limit.ts` middleware to enforce request limits at the API level.

| Endpoint Category                                  | Limit                                  | Cooldown   |
| -------------------------------------------------- | -------------------------------------- | ---------- |
| Login, registration, account restoration           | 5 requests per minute per email and IP | 30 seconds |
| Forgot password, code verification, password reset | 5 requests per minute                  | 60 seconds |
| Team invitation and resend                         | 10 requests per minute per user        | 1 minute   |

- Returns HTTP `429 Too Many Requests` when the limit is exceeded.
- Includes the `Retry-After` response header.
- Protects the API even when requests are sent directly without using the frontend.
- Configured Express `trust proxy` to correctly identify visitor IP addresses behind hosting proxies.
- Uses in-memory counters for a single-server deployment.

**Scalability note:** For multiple API instances, the rate limiter should use a shared store such as Redis to maintain consistent limits across servers.