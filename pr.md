## What

GST on the margin for second-hand works the gallery bought and resells itself (FIN-013, rule 32(5) of the CGST Rules).

- **Switch** in Tax and invoicing, off by default, set by whoever sets up tax once the accountant agrees.
- **Per line of an invoice**: tick the scheme and give what the gallery paid (filled in from the work's cost). GST is then on the difference; a loss counts as zero. Lines without it stay as they were.
- **Only for one work the gallery owns.** Consigned works, framing and the like are refused when the invoice is issued or saved.
- **What was paid stays private**: only people who may see costs can see or change it. Others can still edit the invoice, and the purchase price is kept. The invoice prints the taxable value, not the purchase price, though the buyer can work it out; the settings page says so.
- **Return**: GSTR-1 sheets, HSN summary and the tax page use the margin; the ledger keeps the whole price as sales. A `margin-scheme-record.csv` with selling and purchase price comes with the sheets. The invoice export has a new "GST charged on" column.

## To confirm with the accountant

- GST is added on top of the agreed price; the margin is the price before GST less what was paid.
- The wording on the invoice, and how Zoho Books should take these invoices.

## Checked

Unit, database and all end-to-end suites pass, with a new suite for this: switch off, consigned work, hidden cost, sums to the paisa, loss, credit note, buyer's page, and a month's return equal to the ledger. Pages looked at on a wide and a phone screen. The files were not tried in the GST portal or in Zoho Books.
