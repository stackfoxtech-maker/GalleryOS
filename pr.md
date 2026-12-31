Contact segments and bulk actions (S-CRM-01), and news only for people who agreed to it.

**Segments**
- The contacts list filters by type, tag, interest, budget, advisor, how long nobody was in touch, and what people said about news. It shows how many match.
- A set of filters can be kept under a name. It stays live: people join and leave it as they change. Each person has their own, beside their saved views of the inventory (`saved_views.page`).

**Bulk actions**
- Tick contacts to give them an advisor, or to add and remove tags. Each change is in the log. A contact that cannot be changed stays as it was, and the others go on.
- "Export" leads to the existing export, which needs approval for some roles and is logged.

**Consent**
- The list shows who agreed to news by email and by WhatsApp.
- "Send news" opens a message in the person's own mail program (everyone in Bcc) or on WhatsApp, for the ticked contacts who agreed. Without anyone to write to, the button is off and says why. Those left out are listed with the reason.
- Staff can note what someone told them in person, on paper, by email or by phone. For a person with an account, staff can only note a no: a yes has to come from them.
- What staff noted shows on the person's own privacy page and in their copy of their data, and they can take it back there. The contacts export now uses the same answer.

**Limits**
- One page of the list (50) at a time; campaigns are release 2.
- Marketing staff see shared contacts and their own, as before, not those of another advisor.
- The news filter took 1.4 s with 5,000 contacts who all had an answer on record; the other filters stayed under 40 ms.

**Tests:** 99 unit tests, 908 database tests (14 new), and the end-to-end suites, with a new one for segments. Pages checked in a browser, wide and on a phone.
