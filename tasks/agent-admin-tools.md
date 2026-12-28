# Agent tools for running a challenge

December 27, 2026. Admins will mostly run challenges through agents such as Claude. Repair the tools that failed or misled them.

- [x] Edit points; changing the type or metrics recalculates them
- [x] Send a comment the member can see
- [x] Set and clear the announcement
- [x] List resolved flags with the decision, for agents and the website's Resolved tab
- [x] Let challenge admins delete a member's activity
- [x] Correct the scoring examples, and refuse rules that could only give zero points
- [x] Test the tools against the real API code
- [x] One flag review tool with the evidence, the rule and similar past decisions (see flag-review.md)
- [x] Daily admin summary (see admin-summary.md)
- [ ] Tools for payments, emails, mini-games, removing people and logging for someone
- [ ] Sign in without putting a key in the link

Notes: the website and the API now share one admin edit function. The website still keeps points as they are when only the type changes, because its form shows the points field.
