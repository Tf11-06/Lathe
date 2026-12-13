// Lathe demo data for Ardent Supply Co., a fictional mid-size distributor.
// EVERY IDEA, REPLY AND NOTE HERE IS MADE UP. Ideas are filed by a department
// (adapters/directory/workspace.js); the only people are the fictional automation
// team (Maya, Jonah and Priya). No real companies, people or systems.
//
// Timing is relative to when the data is built, so SLA badges, "3d ago" and
// the overdue counts look right whenever you reset:
//   ageDays + h   created `ageDays` business days ago at local hour `h`
//   ageHours      created that many hours ago (for today's ideas)
//   f             a fraction (0..1) of the way from creation to now, or to
//                 `doneAfter` business days after creation when that is set
//                 (older shipped work, so the Impact trend has history)
import { emptyState } from './json-store.js'
import { createIdea, addComment, updateIdea, setBrief, audit, mergeIdea } from './ideas.js'
import { heuristicBrief } from './assist.js'
import { ticketHours } from './views.js'
import { atLocalTime, subtractBusinessDays, addBusinessDays } from './sla.js'
import { INTAKE_COPY, fill, brandValues } from '../../shared/strings.js'
import { createWorkspaceDirectory } from '../adapters/directory/workspace.js'

const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000
const RECENT_PINGS_MS = 72 * HOUR

export const SEED_IDEAS = [
  // ---- Shipped earlier in the year (older history for the Impact trend) ----
  {
    reporter: 'dept-finance', ageDays: 128, h: 9.5, doneAfter: 14, stage: 'shipped', assignee: 'u-maya',
    description: 'Every month-end I match bank deposits to open invoices line by line in a spreadsheet',
    title: 'Match bank deposits to open invoices at month-end',
    sizing: { timeEach: '2h-plus', frequency: 'monthly', others: 'couple' },
    triage: { systems: ['erp', 'spreadsheets'], repeatability: 'exceptions' },
    steps: [
      { f: 0.05, by: 'u-maya', comment: 'Good candidate. The ERP has a bank feed; we can auto-match exact amounts and leave the rest for review. Can you share last month as a sample?' },
      { f: 0.1, by: 'dept-finance', comment: 'Shared in the finance folder, tab "October".' },
      { f: 0.95, by: 'u-maya', comment: 'Live. Exact matches clear on their own; the leftovers land in a review list each morning.' }
    ]
  },
  {
    reporter: 'dept-sales', ageDays: 117, h: 11.2, doneAfter: 9, stage: 'shipped', assignee: 'u-jonah',
    description: 'After every demo I copy the meeting notes into the CRM opportunity by hand',
    title: 'Copy demo meeting notes into the CRM opportunity',
    sizing: { timeEach: 'under-15', frequency: 'few-weekly', others: 'whole-team' },
    triage: { systems: ['crm', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-jonah', comment: 'We can attach notes from the calendar invite straight to the matching opportunity. Do you always invite from the CRM?' },
      { f: 0.08, by: 'dept-sales', comment: 'Mostly, yes.' },
      { f: 0.95, by: 'u-jonah', comment: 'Shipped. Notes now attach to the opportunity within a few minutes of the meeting ending.' }
    ]
  },
  {
    reporter: 'dept-warehouse', ageDays: 104, h: 8.4, doneAfter: 18, stage: 'shipped', assignee: 'u-priya',
    description: 'Each morning I build the pick list for rush orders by filtering three reports together',
    title: 'Build the morning rush-order pick list automatically',
    sizing: { timeEach: '30-60', frequency: 'daily', others: 'just-me' },
    triage: { systems: ['erp', 'spreadsheets'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-priya', comment: 'Which three reports, and what makes an order a rush?' },
      { f: 0.09, by: 'dept-warehouse', comment: 'Open orders, backorders and the expedite list. Rush means ship-by today or tomorrow.' },
      { f: 0.95, by: 'u-priya', comment: 'Live. The pick list prints at 6:30 every weekday.' }
    ]
  },
  {
    reporter: 'dept-support', ageDays: 92, h: 13.6, doneAfter: 7, stage: 'shipped', assignee: 'u-maya',
    description: 'I send the same "we got your return" email to every customer who opens a return request',
    title: 'Send the return-received email automatically',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'whole-team' },
    triage: { systems: ['helpdesk', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.06, by: 'u-maya', comment: 'Easy win with a helpdesk rule. Drafting the wording for your review.' },
      { f: 0.5, by: 'dept-support', comment: 'Wording approved.' },
      { f: 0.95, by: 'u-maya', comment: 'Live for every new return request.' }
    ]
  },
  {
    reporter: 'dept-people', ageDays: 80, h: 10.1, doneAfter: 12, stage: 'shipped', assignee: 'u-priya',
    description: 'Every Friday I chase managers by email for timesheet approvals that are still pending',
    title: 'Chase pending timesheet approvals every Friday',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['hris', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-priya', comment: 'The HR system can list pending approvals. Should reminders go to the manager only, or copy you?' },
      { f: 0.1, by: 'dept-people', comment: 'Manager only, and a summary to me.' },
      { f: 0.95, by: 'u-priya', comment: 'Shipped. Managers get a reminder at 10 am Friday; you get the summary at noon.' }
    ]
  },
  {
    reporter: 'dept-operations', ageDays: 66, h: 9.0, doneAfter: 15, stage: 'shipped', assignee: 'u-jonah',
    description: "Every Monday I paste last week's on-time delivery numbers into the ops review deck",
    title: 'Fill the weekly ops review deck with on-time delivery numbers',
    sizing: { timeEach: '1-2h', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['erp', 'documents'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-jonah', comment: 'We can generate the charts and drop them into the deck template. Is the template stable week to week?' },
      { f: 0.08, by: 'dept-operations', comment: 'Yes, same five slides.' },
      { f: 0.95, by: 'u-jonah', comment: 'Live. The deck is in the shared drive by 7 am Monday.' }
    ]
  },
  {
    reporter: 'dept-procurement', ageDays: 55, h: 14.3, doneAfter: 10, stage: 'shipped', assignee: 'u-maya',
    description: 'When a vendor confirms an order by email I update the expected date in the ERP myself',
    title: 'Update expected dates from vendor order confirmations',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'couple' },
    triage: { systems: ['erp', 'email'], repeatability: 'exceptions' },
    steps: [
      { f: 0.05, by: 'u-maya', comment: 'We can read the date from the confirmation and flag anything unclear for you. Do vendors reply to a shared inbox?' },
      { f: 0.1, by: 'dept-procurement', comment: 'Yes, the purchasing inbox.' },
      { f: 0.95, by: 'u-maya', comment: 'Shipped. Clear dates update automatically; unclear ones go to a review list.' }
    ]
  },
  {
    reporter: 'dept-it', ageDays: 44, h: 10.7, doneAfter: 8, stage: 'shipped', assignee: 'u-priya',
    description: 'I reset the same shared-drive permissions by hand whenever someone changes teams',
    title: 'Update shared-drive access when someone changes teams',
    sizing: { timeEach: '15-30', frequency: 'few-weekly', others: 'just-me' },
    triage: { systems: ['hris', 'documents'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-priya', comment: 'We can key this off the department change in the HR system. Is there a folder map per team?' },
      { f: 0.1, by: 'dept-it', comment: 'There is a sheet, I will share it.' },
      { f: 0.95, by: 'u-priya', comment: 'Live. Access follows the department change within the hour.' }
    ]
  },
  // ---- Shipped ----
  {
    reporter: 'dept-operations', ageDays: 31, h: 9.2, stage: 'shipped', assignee: 'u-jonah',
    description: "Every afternoon I email the warehouse the list of tomorrow's outbound shipments",
    title: "Email the warehouse tomorrow's outbound shipment list",
    sizing: { timeEach: 'under-15', frequency: 'daily', others: 'whole-team' },
    triage: { systems: ['erp', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-maya', comment: 'Quick one. We can run this straight from the ERP on a schedule. Which distribution list should it go to?' },
      { f: 0.07, by: 'dept-operations', comment: 'The warehouse leads list, please.' },
      { f: 0.93, by: 'u-jonah', comment: 'Live: the list now goes out at 3 pm every weekday on its own.' }
    ]
  },
  {
    reporter: 'dept-it', ageDays: 28, h: 10.4, stage: 'shipped', assignee: 'u-maya',
    description: 'I tag IT tickets by hand when they mention the VPN or the network being down',
    title: 'Auto-tag IT tickets that mention a network outage',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'couple' },
    triage: { systems: ['helpdesk'], repeatability: 'exceptions' },
    steps: [
      { f: 0.03, by: 'u-maya', comment: 'This is a built-in helpdesk trigger, so no new code needed. Looking at the keyword list now.' },
      { f: 0.06, by: 'u-maya', internal: true, comment: 'Native trigger, not a custom flow. Keep the keyword list under 15 terms.' },
      { f: 0.9, by: 'u-maya', comment: 'Done. The trigger is live and tags matching tickets within a minute.' }
    ]
  },
  {
    reporter: 'dept-marketing', ageDays: 26, h: 14.1, stage: 'shipped', assignee: 'u-priya',
    description: 'I download the weekly product webinar sign-ups and paste them into our email list',
    title: 'Move weekly webinar sign-ups into the marketing email list',
    sizing: { timeEach: '15-30', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['spreadsheets', 'other'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-priya', comment: 'Thanks for sending this in. Which tool does the email list live in?' },
      { f: 0.08, by: 'dept-marketing', comment: 'Our email marketing platform. We export a CSV from the webinar tool and import it.' },
      { f: 0.92, by: 'u-priya', comment: 'Shipped. Sign-ups now sync every Monday morning, duplicates skipped.' }
    ]
  },
  {
    reporter: 'dept-finance', ageDays: 22, h: 8.6, stage: 'shipped', assignee: 'u-maya',
    description: 'Every morning I pull the credit hold list out of the ERP and paste it into a spreadsheet before the collections call',
    title: 'Pull the credit hold list out of the ERP into a spreadsheet',
    sizing: { timeEach: '15-30', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'spreadsheets', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.03, by: 'u-jonah', comment: 'We can schedule that report and email it before 8. Who else uses the list?' },
      { f: 0.06, by: 'dept-finance', comment: 'Me and one other person on the collections call.' },
      { f: 0.88, by: 'u-maya', comment: 'Live: the credit hold list lands in both your inboxes at 7:30 every weekday.' }
    ]
  },
  {
    reporter: 'dept-support', ageDays: 19, h: 13.0, stage: 'shipped', assignee: 'u-priya',
    description: 'When a case has been waiting on the customer for three days I send the same follow-up by hand',
    title: 'Follow up on cases waiting on the customer for 3 days',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'whole-team' },
    triage: { systems: ['helpdesk'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-priya', comment: 'The helpdesk can do this with a built-in automation. Drafting the wording now, can you review it?' },
      { f: 0.5, by: 'dept-support', comment: 'The wording looks good to us.' },
      { f: 0.9, by: 'u-priya', comment: 'Live. Cases get the follow-up after 3 days and close after 7 with no reply.' }
    ]
  },
  {
    reporter: 'dept-people', ageDays: 17, h: 11.3, stage: 'shipped', assignee: 'u-jonah',
    description: 'When a new hire or a leaver is entered in the HR system I copy their details into the IT setup checklist by hand',
    title: 'Create the IT setup checklist from each HR system hire or leaver',
    sizing: { timeEach: '15-30', frequency: 'few-weekly', others: 'couple' },
    triage: { systems: ['hris', 'documents'], repeatability: 'exceptions' },
    steps: [
      { f: 0.05, by: 'u-maya', comment: 'Makes sense. Which fields do you copy over?' },
      { f: 0.9, by: 'u-jonah', comment: 'Shipped: hires and leavers now create the checklist with name, start or end date, manager and location filled in.' }
    ]
  },
  {
    reporter: 'dept-warehouse', ageDays: 15, h: 9.8, stage: 'shipped', assignee: 'u-maya',
    description: 'I print pallet labels one at a time from the shipment screen',
    title: 'Print all pallet labels for a shipment in one click',
    sizing: { timeEach: '15-30', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'other'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-priya', comment: 'We can batch them. Do you print per shipment or per order?' },
      { f: 0.07, by: 'dept-warehouse', comment: 'Per shipment, usually 10 to 20 at a time.' },
      { f: 0.92, by: 'u-maya', comment: 'Shipped. One button prints every label on the shipment.' }
    ]
  },

  {
    reporter: 'dept-finance', ageDays: 24, h: 13.2, stage: 'shipped', assignee: 'u-jonah',
    description: 'When an invoice hits 30 days past due I email the customer a reminder by hand',
    title: 'Send past-due reminders automatically at 30 days',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['erp', 'email'], repeatability: 'exceptions' },
    steps: [
      { f: 0.04, by: 'u-maya', comment: 'The ERP can do this natively with a dunning setup. Which wording do you use today?' },
      { f: 0.08, by: 'dept-finance', comment: 'We will attach the current template.' },
      { f: 0.9, by: 'u-jonah', comment: 'Live: reminders go out Monday morning, and you get a copy of the list.' }
    ]
  },
  {
    reporter: 'dept-warehouse', ageDays: 21, h: 8.8, stage: 'shipped', assignee: 'u-priya',
    description: "Before shift change I count the day's picked orders and write the number on the whiteboard",
    title: "Post the day's picked-order count to the shift leads",
    sizing: { timeEach: 'under-15', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'chat'], repeatability: 'same' },
    steps: [
      { f: 0.04, by: 'u-priya', comment: 'We can post that to the team chat automatically. What time is shift change?' },
      { f: 0.07, by: 'dept-warehouse', comment: '2:30 pm.' },
      { f: 0.9, by: 'u-priya', comment: 'Live: the picked-order count posts to the shift leads channel at 2:25 pm every weekday.' }
    ]
  },
  {
    reporter: 'dept-support', ageDays: 16, h: 14.6, stage: 'shipped', assignee: 'u-maya',
    description: 'Every Friday I send our key accounts the same open-case status email by hand',
    title: 'Send the weekly open-case status email to key accounts',
    sizing: { timeEach: '15-30', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['email', 'helpdesk'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-jonah', comment: 'Easy one. Who is on the distribution list, and does it change week to week?' },
      { f: 0.09, by: 'dept-support', comment: 'Same list every week. We will send it over.' },
      { f: 0.9, by: 'u-maya', comment: 'Shipped. The email goes out Fridays at 9 am from the shared support inbox.' }
    ]
  },

  // ---- Testing ----
  {
    reporter: 'dept-procurement', ageDays: 14, h: 10.0, stage: 'testing', assignee: 'u-maya',
    description: 'I copy tracking numbers from vendor ship confirmations into the PO notes so sales can see them',
    title: 'Copy vendor tracking numbers from emails into PO notes',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'just-me' },
    triage: { systems: ['email', 'erp'], repeatability: 'exceptions' },
    steps: [
      { f: 0.05, by: 'u-maya', comment: 'Scoped: we will parse the five most common vendor formats first.' },
      { f: 0.6, by: 'u-maya', internal: true, comment: 'Two vendors only send the number inside a PDF. Skipping those for v1.' },
      { f: 0.88, by: 'u-maya', comment: 'A test build is live for you. Forward 3 vendor emails to the test inbox and tell us if the notes look right.' }
    ]
  },
  {
    reporter: 'dept-sales', ageDays: 12, h: 15.2, stage: 'testing', assignee: 'u-priya',
    description: "Before every quote I look up the customer's order history, open cases and credit terms in three places",
    title: 'Pull order history, open cases and credit terms before each quote',
    sizing: { timeEach: '15-30', frequency: 'few-weekly', others: 'couple' },
    triage: { systems: ['erp', 'crm', 'helpdesk'], repeatability: 'same' },
    steps: [
      { f: 0.06, by: 'u-maya', comment: 'Good one. Testing a single lookup page that pulls all three now.' },
      { f: 0.85, by: 'u-priya', comment: 'Try it on two real quotes this week and let us know what is missing.' }
    ]
  },
  {
    reporter: 'dept-sales', ageDays: 11, h: 9.4, stage: 'testing', assignee: 'u-maya',
    description: 'Every Monday I build the pipeline summary by rep from CRM opportunities by hand',
    title: 'Build the weekly pipeline summary by rep from the CRM',
    sizing: { timeEach: '1-2h', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['crm', 'spreadsheets', 'email'], repeatability: 'exceptions' },
    steps: [
      { f: 0.04, by: 'u-maya', comment: "Thanks for sending this in. Can you send last week's summary so we match the format?" },
      { f: 0.12, by: 'dept-sales', comment: 'Attached. Same columns every week.' },
      { f: 0.87, by: 'u-maya', comment: "The first automated version is in your inbox as a test. Can you compare it with this Monday's numbers?" }
    ]
  },

  // ---- Building ----
  {
    reporter: 'dept-support', ageDays: 13, h: 8.9, stage: 'building', assignee: 'u-maya',
    description: 'I export open cases to a spreadsheet and flag the ones nobody has touched in 5 days',
    title: 'Flag support cases nobody has touched in 5 days',
    sizing: { timeEach: '30-60', frequency: 'few-weekly', others: 'couple' },
    triage: { systems: ['helpdesk', 'spreadsheets'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-jonah', comment: 'Building this as a daily digest in the team chat. First version next week.' },
      { f: 0.5, by: 'u-maya', internal: true, comment: 'The 3-day follow-up automation already reads last-updated. Reusing that query.' }
    ]
  },
  {
    reporter: 'dept-operations', ageDays: 10, h: 13.5, stage: 'building', assignee: 'u-jonah',
    description: 'For every new customer account I build the same onboarding checklist from a template on the shared drive',
    title: 'Create the new-account onboarding checklist from a template',
    sizing: { timeEach: '15-30', frequency: 'weekly', others: 'whole-team' },
    triage: { systems: ['documents'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-jonah', comment: 'On it. Which fields change per account?' },
      { f: 0.1, by: 'dept-operations', comment: 'Customer name, go-live date, number of ship-to addresses and the account owner.' }
    ]
  },
  {
    reporter: 'dept-warehouse', ageDays: 9, h: 10.7, stage: 'building', assignee: 'u-priya',
    description: 'Each morning I build the backorder list from open sales orders',
    title: 'Build the morning backorder list from open sales orders',
    sizing: { timeEach: '30-60', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'spreadsheets'], repeatability: 'exceptions' },
    steps: [
      { f: 0.05, by: 'u-priya', comment: 'Thanks for sending this in. Which order lines count as backordered for this list?' },
      { f: 0.1, by: 'dept-warehouse', comment: 'Anything allocated short or not picked yet, grouped by promised ship date.' }
    ]
  },
  {
    reporter: 'dept-it', ageDays: 8, h: 14.8, stage: 'building', assignee: 'u-jonah',
    description: 'Every week I write the IT change summary by reading through every closed change request',
    title: 'Draft the weekly IT change summary from closed change requests',
    sizing: { timeEach: '1-2h', frequency: 'weekly', others: 'couple' },
    triage: { systems: ['other'], repeatability: 'judgment' },
    steps: [
      { f: 0.06, by: 'u-maya', comment: 'We can draft it and you edit. Does the summary follow a template?' },
      { f: 0.1, by: 'dept-it', comment: 'Yes, the same four headings every time.' },
      { f: 0.5, by: 'u-jonah', internal: true, comment: 'Wording is a judgment call, so a draft plus a human edit is the right shape.' }
    ]
  },

  // ---- Scoped ----
  {
    reporter: 'dept-warehouse', ageDays: 8, h: 9.1, stage: 'scoped', assignee: 'u-maya',
    description: 'Each afternoon I check which inbound deliveries are overdue and email the buyers a list',
    title: 'Daily list of overdue inbound deliveries, emailed to buyers',
    sizing: { timeEach: '30-60', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.06, by: 'u-priya', comment: 'We can do this as a scheduled report straight out of the ERP. Scoping it now.' },
      { f: 0.4, by: 'u-maya', internal: true, comment: 'Native scheduled report plus email. No custom code needed.' }
    ]
  },
  {
    reporter: 'dept-finance', ageDays: 7, h: 11.0, stage: 'scoped', assignee: 'u-maya',
    description: 'Every Friday I build the AR aging summary for the sales managers from three reports',
    title: 'Weekly AR aging summary for the sales managers',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['erp', 'spreadsheets', 'email'], repeatability: 'same' },
    steps: [
      { f: 0.05, by: 'u-maya', comment: 'Thanks for sending this in. Which three reports feed it?' },
      { f: 0.12, by: 'dept-finance', comment: 'The aging report, the credit hold list and the unapplied cash report.' }
    ]
  },
  {
    reporter: 'dept-finance', ageDays: 7, h: 15.6, stage: 'scoped', assignee: 'u-maya',
    description: 'At month end I match every freight invoice against our shipment records in a spreadsheet',
    title: 'Match month-end freight invoices against shipment records',
    sizing: { timeEach: '2h-plus', frequency: 'monthly', others: 'just-me' },
    triage: { systems: ['spreadsheets', 'erp'], repeatability: 'exceptions' },
    steps: [{ f: 0.05, by: 'u-maya', comment: 'We will start with the matching step and leave the exceptions to you.' }]
  },
  {
    reporter: 'dept-marketing', ageDays: 6, h: 10.3, stage: 'scoped', assignee: 'u-priya',
    description: 'After every trade show I clean up the lead lists into one spreadsheet',
    title: 'Clean trade show lead lists into one spreadsheet',
    sizing: { timeEach: '1-2h', frequency: 'monthly', others: 'couple' },
    triage: { systems: ['spreadsheets', 'documents'], repeatability: 'exceptions' },
    steps: [
      { f: 0.06, by: 'u-priya', comment: 'Could be a good one. How many lists per show, and what usually needs fixing?' },
      { f: 0.12, by: 'dept-marketing', comment: 'Usually 3 to 5, with duplicates and mixed phone formats.' }
    ]
  },

  // ---- Reviewing ----
  {
    reporter: 'dept-people', ageDays: 6, h: 9.9, stage: 'reviewing', assignee: 'u-maya',
    description: 'For every new hire I send the same welcome email, policy documents and first-week schedule by hand',
    title: 'Send new hire welcome email, policies and first-week schedule',
    sizing: { timeEach: '30-60', frequency: 'monthly', others: 'whole-team' },
    triage: { systems: ['hris', 'email', 'documents'], repeatability: 'same' },
    steps: [{ f: 0.05, by: 'u-maya', comment: 'Great candidate. Can you send the checklist you use today?' }]
  },
  {
    reporter: 'dept-procurement', ageDays: 5, h: 14.2, stage: 'reviewing', assignee: 'u-jonah',
    description: 'I re-key PO numbers from vendor emails into the ERP every day',
    title: 'Re-key PO numbers from vendor emails into the ERP',
    sizing: { timeEach: '15-30', frequency: 'daily', others: null },
    steps: [
      { f: 0.05, by: 'u-jonah', comment: 'Thanks for sending this in. Which vendors send the most of these, and do the PO numbers always sit in the subject line?' },
      { f: 0.1, by: 'u-jonah', internal: true, comment: 'Could be an inbox rule into a shared folder plus one small flow. Need sample emails from 3 vendors.' },
      { f: 0.3, by: 'dept-procurement', comment: 'Mostly the top 5 vendors. Subject line for two of them, the body for the rest.' }
    ]
  },
  {
    reporter: 'dept-support', ageDays: 4, h: 10.6, stage: 'reviewing', assignee: 'u-priya',
    description: 'Every week I pull case volume by customer into a spreadsheet for the account reviews',
    title: 'Weekly case volume by customer report',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'just-me' },
    triage: { systems: ['helpdesk', 'spreadsheets'], repeatability: 'same' },
    steps: [{ f: 0.05, by: 'u-maya', comment: 'The helpdesk reporting might cover this already. Checking before we build anything.' }]
  },
  {
    reporter: 'dept-operations', ageDays: 3, h: 8.4, stage: 'reviewing', assignee: 'u-jonah',
    description: 'Each day I email the account managers a list of orders that missed their promised ship date',
    title: 'Daily email of late orders to the account managers',
    sizing: { timeEach: '15-30', frequency: 'daily', others: 'couple' },
    triage: { systems: ['erp', 'email'], repeatability: 'same' },
    steps: [{ f: 0.08, by: 'u-jonah', comment: 'Thanks for sending this in. Is the promised date kept on the order line in the ERP, or somewhere else?' }]
  },
  {
    reporter: 'dept-support', ageDays: 3, h: 13.3, stage: 'reviewing', assignee: 'u-maya',
    description: 'I route new support emails to the right person by hand based on the product line',
    title: 'Auto-route new support emails by product line',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'whole-team' },
    triage: { systems: ['helpdesk'], repeatability: 'exceptions' },
    steps: [{ f: 0.08, by: 'u-maya', comment: 'Helpdesk routing rules should cover this. Can you list the product lines and who owns each?' }]
  },

  // ---- New ----
  {
    reporter: 'dept-warehouse', ageDays: 5, h: 9.0, stage: 'new',
    description: 'I re-type lot numbers from the packing slip into the receiving screen for every inbound delivery',
    title: 'Re-type lot numbers from packing slips into the receiving screen',
    sizing: { timeEach: '1-2h', frequency: 'daily', others: 'couple' }
  },
  {
    reporter: 'dept-operations', ageDays: 2, h: 11.2, stage: 'new',
    description: 'I hand-copy return authorization numbers from customer emails into the vendor portal',
    title: 'Copy return authorization numbers into the vendor portal',
    sizing: { timeEach: '15-30', frequency: 'few-weekly', others: 'just-me' }
  },
  {
    reporter: 'dept-leadership', ageDays: 1, h: 16.0, stage: 'new',
    description: 'Every Monday I ask for a list of open quotes over $50k, and someone pulls it together by hand',
    title: 'Monday list of open quotes over $50k',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'just-me' }
  },
  {
    reporter: 'dept-leadership', ageHours: 20, stage: 'new',
    description: 'Every week I compile the KPI numbers from four different reports into one summary deck',
    title: 'Compile the weekly KPI deck from four reports',
    sizing: { timeEach: '1-2h', frequency: 'weekly', others: 'just-me' }
  },
  {
    reporter: 'dept-sales', ageHours: 7, stage: 'new',
    description: 'Every week I chase quotes that have had no reply for 7 days with the same follow-up email',
    title: 'Send follow-ups on quotes with no reply after 7 days',
    sizing: { timeEach: '30-60', frequency: 'weekly', others: 'couple' }
  },
  {
    reporter: 'dept-people', ageHours: 3, stage: 'new',
    description: 'Several times a day someone emails to ask for their PTO balance and I look it up in the HR system',
    title: 'Answer PTO balance questions without a manual lookup',
    sizing: { timeEach: '15-30', frequency: 'multiple-daily', others: 'couple' }
  },
  {
    reporter: 'dept-support', ageHours: 1, stage: 'new',
    description: 'Customers keep asking how to send back a wrong item and I paste the same return steps in from a doc',
    title: 'Send standard return instructions from a reply template',
    sizing: { timeEach: null, frequency: 'multiple-daily', others: null }
  },

  // ---- Not a Fit ----
  {
    reporter: 'dept-it', ageDays: 18, h: 9.5, stage: 'not-a-fit', assignee: 'u-jonah',
    description: 'I would love the customer ordering portal rebuilt in a newer framework',
    title: 'Rebuild the customer ordering portal in a newer framework',
    sizing: { timeEach: null, frequency: 'irregular', others: null },
    reason: 'This is a software development project rather than an automation, so it belongs on the IT roadmap where it can be planned and staffed properly.'
  },
  {
    reporter: 'dept-sales', ageDays: 14, h: 10.9, stage: 'not-a-fit', assignee: 'u-priya',
    description: 'I wish the price list updated itself when a vendor changes costs',
    title: 'Update the price list when a vendor changes costs',
    sizing: { timeEach: null, frequency: 'irregular', others: null },
    reason: 'Vendor cost files arrive in five different formats with no pattern yet. Once Procurement standardizes them, send this again and we will pick it up.'
  },
  {
    reporter: 'dept-leadership', ageDays: 3, h: 10.2, stage: 'new',
    description: 'Every Monday I put together a summary of the sales pipeline per rep from the CRM for the leadership meeting',
    title: 'Summarize the sales pipeline per rep for the Monday leadership meeting',
    sizing: { timeEach: '1-2h', frequency: 'weekly', others: 'just-me' },
    mergeInto: 'Build the weekly pipeline summary by rep from the CRM'
  },
  {
    reporter: 'dept-support', ageDays: 11, h: 15.4, stage: 'not-a-fit', assignee: 'u-maya',
    description: 'Resetting customer portal passwords takes up a lot of my day',
    title: 'Customer portal password resets take up a lot of the day',
    sizing: { timeEach: 'under-15', frequency: 'multiple-daily', others: 'just-me' },
    reason: 'Self-service password reset for the customer portal goes live next month, so a separate automation would duplicate it.'
  }
]

// Stages a seeded idea walks through to reach its final column, so the
// activity log reads like real history.
const PATH = ['new', 'reviewing', 'scoped', 'building', 'testing', 'shipped']

// Shipped ideas whose hours were measured afterwards, as a share of the
// estimate: some beat it, some fall short, as real ones do.
const MEASURED = {
  'Match bank deposits to open invoices at month-end': 0.85,
  'Send the return-received email automatically': 1.2,
  'Build the morning rush-order pick list automatically': 0.9,
  'Update expected dates from vendor order confirmations': 1.05,
  'Update shared-drive access when someone changes teams': 0.7
}
const SCOPED_STAGES = PATH.slice(2)

const fakeTranscript = (def, brand) => [
  { role: 'user', text: def.description },
  { role: 'assistant', text: 'Got it. A few quick optional questions.' },
  { role: 'assistant', text: `${fill(INTAKE_COPY.confirmLead, brand)} "${def.title}". ${INTAKE_COPY.confirmAsk}` },
  { role: 'user', text: 'Yes' }
]

const createdAtOf = (def, now, tz) => {
  let t = now - (def.ageHours || 0) * HOUR
  if (def.ageDays) t = atLocalTime(subtractBusinessDays(now, def.ageDays, tz), def.h || 10, tz).getTime()
  return Math.min(t, now - 20 * MINUTE)
}

export const buildSeedState = ({ now = Date.now(), tz }) => {
  const state = emptyState()
  const directory = createWorkspaceDirectory({ getWorkspace: () => state.workspace })
  const brand = brandValues(state.workspace)
  const person = id => directory.get(id)
  const team = directory.team()
  const dated = SEED_IDEAS.map(def => ({ def, createdAt: createdAtOf(def, now, tz) })).sort((a, b) => a.createdAt - b.createdAt)

  const idsByTitle = new Map()
  dated.forEach(({ def, createdAt }) => {
    const end = def.doneAfter ? Math.min(addBusinessDays(createdAt, def.doneAfter, tz).getTime(), now) : now
    const elapsed = Math.max(end - createdAt, MINUTE)
    const at = f => new Date(Math.min(createdAt + elapsed * f, now - MINUTE))
    const ticket = createIdea(state, {
      reporter: person(def.reporter),
      description: def.description,
      title: def.title,
      sizing: def.sizing,
      transcript: fakeTranscript(def, brand),
      intakeStartedAt: new Date(createdAt - (35 + (def.description.length % 35)) * 1000),
      now: new Date(createdAt),
      team
    })
    idsByTitle.set(def.title, ticket.id)
    const triager = person(def.assignee || 'u-maya')
    if (def.assignee) updateIdea(state, ticket.id, { assigneeId: def.assignee }, { by: triager, now: at(0.02), directory })
    if (def.triage) updateIdea(state, ticket.id, def.triage, { by: triager, now: at(0.03), directory })
    // Every idea arrives with the assistant's brief; ideas that reached
    // Scoped also carry the build effort the team settled on.
    const brief = heuristicBrief({ title: ticket.title, description: ticket.description, sizing: ticket.sizing, hours: ticketHours(ticket).hours })
    setBrief(state, ticket.id, { brief, source: 'mock', now: new Date(createdAt + MINUTE) })
    if (SCOPED_STAGES.includes(def.stage)) updateIdea(state, ticket.id, { effort: def.effort || brief.effort }, { by: triager, now: at(0.04), directory })
    ;(def.steps || []).forEach(step => {
      const author = person(step.by)
      addComment(state, ticket.id, { author, body: step.comment, internal: Boolean(step.internal), now: at(step.f), isTeam: author.roles.includes('team'), team })
    })
    const target = def.stage === 'not-a-fit' ? 'reviewing' : def.stage
    const stops = PATH.slice(1, PATH.indexOf(target) + 1)
    stops.forEach((stage, i) => updateIdea(state, ticket.id, { stage }, { by: triager, now: at(0.15 + 0.75 * ((i + 1) / stops.length)), directory }))
    if (def.stage === 'not-a-fit') updateIdea(state, ticket.id, { stage: 'not-a-fit', reason: def.reason }, { by: triager, now: at(0.9), directory })
    if (MEASURED[def.title] && ticketHours(ticket).hours) updateIdea(state, ticket.id, { measuredHours: Math.round(ticketHours(ticket).hours * MEASURED[def.title]) }, { by: triager, now: at(0.99), directory })
    if (def.mergeInto) mergeIdea(state, ticket.id, idsByTitle.get(def.mergeInto), { by: person('u-maya'), now: at(0.4) })
  })

  // Pings from the last three days stay unread, so the bell has something in
  // it for the people who'd plausibly have it; older ones are history.
  state.notifications = state.notifications.filter(n => now - new Date(n.createdAt).getTime() <= RECENT_PINGS_MS)
  audit(state, { actor: null, action: 'workspace.created', detail: 'Demo workspace created', now })
  return state
}
