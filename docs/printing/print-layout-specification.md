# OT register print layout specification

## Reference review status

Both authorized JPEGs were readable outside the repository. The blank image is 1280 × 937 pixels and the filled image is 1280 × 903 pixels. The blank supplied the printed form, while the filled image was reviewed with the employee header masked. No filled values or photographs are included here.

The blank preprints 13 numbered columns. The filled form adds an unnumbered Date area ahead of Column 1 and labels Column 1 as Train No. Both show grouped Station From/To headings, a separate numbered band and 13 ruled body rows. In the blank photograph, the table starts at about y=183 px, the heading separator at 359 px, the numbered-band bottom at 392 px and the table bottom at 804 px. The body intervals are mostly 30–32 px, with a roughly 40 px final interval. The main heading is about 28% of the photographed table height, the numbered band about 5%, and the body about 66%. Values are approximate image-plane readings.

The photos are skewed and cropped. The blank grid drifts right toward the bottom, and filled horizontal rules slope downward across the photo. Full page edges and a physical scale are unavailable. The proposed millimetres below use A4 and selected proportions as a design basis. The owner approved the proposed Step 6.2 geometry for implementation. Actual-size printer verification remains pending.

## Approved page and header

Use **A4 landscape, 297 × 210 mm**, with table left and right margins of **10 mm**, a top content margin of **10 mm** and a bottom safety margin of **10 mm**. The content area is **277 × 190 mm**. Coordinates use the page's upper-left corner. Align **S. C. Rly.** at x=10 mm and right-align the English form reference at x=287 mm in y=10–16 mm. Use the owner-approved form reference **G.R. 9 / C and T. 432-B**.

Center the title **RUNNING STAFF HOURS OF DUTY REGISTER FOR THE MONTH OF** with month and year on y=18–24 mm. Add the explicit 14-day period on y=25–30 mm as an English adaptation. Place Name, Designation, PF/A/c or Ticket No., Headquarters and Shed/Yard in one underlined field band at y=31–39 mm. Approved band widths are 67, 54, 56, 48 and 52 mm respectively. Preserve both saved PF and account/ticket values under **PF/A/c or Ticket No.**. When both values are present, separate them with a slash. Start the table at y=42 mm.

| Element                           | Approved value                                                                                                                                                                                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typography                        | Arial or an owner-approved bundled metric-compatible sans-serif. Title 12 pt bold, railway heading 11 pt bold, reference 8 pt bold, field labels and values 9 pt, table labels 8.5 pt, numbers and body 8 pt, compact multiline content 7.5 pt. Photo cannot establish the original font or physical point sizes. |
| Horizontal and vertical alignment | Center table labels and content. Group Station above From and To in the heading only. Preserve 14 physical cells in the number band and all body rows.                                                                                                                                                            |
| Main heading band                 | 37 mm total. Proposed Station group line 13 mm from band top.                                                                                                                                                                                                                                                     |
| Numbered band                     | 7 mm. Body begins at y=86 mm.                                                                                                                                                                                                                                                                                     |
| Body rows                         | 13 rows at 7.2 mm each. Duty region 93.6 mm tall.                                                                                                                                                                                                                                                                 |
| Table footprint                   | 277 × 137.6 mm. Bottom at y=179.6 mm, leaving 30.4 mm to the page edge. Do not use the remaining space to add rows without approval.                                                                                                                                                                              |
| Borders                           | 0.25 mm internal rules and 0.45 mm outer rules. Proposed 0.25 mm special-duty side lines. These reflect the difference in visual weight in the blank. Exact thickness cannot be recovered from JPEG edges.                                                                                                        |
| Capacity                          | Page 1 holds 13 actual rows. Each continuation sheet holds one Continue row and up to 12 actual rows. Confirm legibility and long-content handling before freezing capacity.                                                                                                                                      |

## Physical columns

Preserve physical cells and the numbered heading row, with Date unnumbered. Center headings and data horizontally and vertically. The scanned filled-grid intervals, read near the numbered band, total approximately 1231 px. The approved widths sum to **277 mm**. Column 1 is deliberately widened to keep Maintenance Duty and its two side rules in one cell.

| Number | Heading                                                        | Approved width (mm) |
| ------ | -------------------------------------------------------------- | ------------------- |
| —      | Date                                                           | 18                  |
| 1      | Train No.                                                      | 24                  |
| 2      | Station From                                                   | 18                  |
| 3      | Station To                                                     | 18                  |
| 4      | Actual time of departure                                       | 17                  |
| 5      | Actual time of Arrival                                         | 16                  |
| 6      | Time of signing on                                             | 18                  |
| 7      | Time of signing off                                            | 19                  |
| 8      | Duty Hours from departure to arrival                           | 24                  |
| 9      | Duty Hours from signing on to signing off                      | 26                  |
| 10     | Progressive hours of duty                                      | 23                  |
| 11     | Out station rest                                               | 14                  |
| 12     | Home station rest                                              | 15                  |
| 13     | Periodic rests (Actual hours and night in Bed to be indicated) | 27                  |

Preserve existing Column 8 and Late Memo behavior. No new Running Hours calculation. Render effective Duty Hours and Progressive Hours, manual rest and overrides, and date-specific overnight or multi-day projections. Preserve DD/MM/YYYY, 24-hour HH:MM, durations beyond 24 hours, explicit zero, unknown blanks and non-applicable dashes.

## Special duties

The filled photo shows handwritten Maintenance Duty, TR, LAP and In Route with horizontal side lines. In the approved digital layout, special-duty labels and side lines may span applicable unused cells. Preserve every physical cell and border, leave populated cells unobstructed and keep Maintenance Duty on one line where it fits. Preserve effective signing, Duty Hours, Progressive Hours and existing In Route projection semantics. Other Duty uses ordinary unmerged cells.

Long content wraps within available space. Compact text uses a minimum of **7.5 pt**. Printing and PDF export must reject layouts that would clip content. Step 6.3 validates the header bands and visibly reports overflow without hiding the input. Body measurement and output integration belong to subsequent steps.

## Continuation pages

Every page repeats the same register format, full header and column headings. Page 1 starts with the first actual duty. On all later pages, use centered **Continue** in Column 1 and the preceding page's closing effective Progressive Hours in Column 10. Leave the Date and remaining cells blank. Keep all 14 cells and borders. An explicit zero displays as `00:00`; an unknown balance stays blank. Resume actual duties on the second body row. The continuation row is print-only and never changes duty records, row identities or Progressive Hours.

Count the continuation row against available body height. For a future approved layout with equal body-row heights, if a page fits N body rows, a continuation page fits at most N−1 actual rows. If the reference requires variable row heights, reserve the continuation row's measured height before placing actual duties. The approved uniform grid gives 13 first-page duties and 12 duties per continuation page. Validate overflow and minimum legibility before adoption.

### Synthetic illustration

The following shows only the populated fields. All other physical cells remain present. Header and column headings repeat on both pages.

| Page and body row                 | Date       | Column 1         | Column 9 | Column 10 |
| --------------------------------- | ---------- | ---------------- | -------- | --------- |
| 1, first duty                     | 01/12/2026 | Maintenance Duty | 08:00    | 08:00     |
| 1, last duty in this illustration | 02/12/2026 | 00042            | 04:00    | 12:00     |
| 2, first row                      |            | Continue         |          | 12:00     |
| 2, first new duty                 | 03/12/2026 | TR               | 00:00    | 12:00     |

The schematic omits intervening rows. The owner approved the layout and continuation rules for implementation. The unusual final ruled row in the blank photo is normalized to the standard row height in this proposal.

## Preview and output eligibility

The owner approved preview-only handling for empty registers and registers with any unresolved rowless duty, including mixed registers that also contain printable physical rows. Show an empty register as one blank ruled sheet and keep the draft summary separate from printable content. Future print and PDF operations require a current loaded snapshot, at least one actual physical row, no unresolved rowless duties, and completed valid header and body checks on every page. A check that is incomplete or fails on an offscreen page blocks the entire document. Step 6.6 keeps both output actions disabled.
