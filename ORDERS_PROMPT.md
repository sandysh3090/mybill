# MyBill Orders — Build Prompt

A shop shares one link. Anyone can open it, see the shop, and send an order note. No install and no account are required. The shop sees that note, accepts or rejects, and later writes one bill against it. A transporter uses the same link. The accepted note becomes a bilty instead of a shop bill.

The first release is still the bill: create it, save it, send the link. Build this order link next, as soon as that share works. Do not build a private shopping list that has no shop.

Read this with the current app. Accounts stay name, mobile, and password. Do not add OTP.

## 0. Why this one is worth it

Sharma Kirana already sends a WhatsApp message: "Send your list, we will deliver." The link turns that message into a note the shop can accept and turn into a bill.

A person who has never opened MyBill can place the order. That is the same growth as the bill link. A private list that waits until both sides have accounts does not grow the network. This link does.

Logged-in customers use the same form. Their name and mobile are filled in. The bill can land in My Bills. Login is an upgrade, not the gate.

## 1. Decisions already made

1. **The shop link is the front door.** `/b/{token}` shows the shop and a Place an order action. The shop shares that link or the business QR. The words they share can say they deliver.
2. **A guest can send the note.** Name, mobile, a location line, Delivery or Pickup, and the items. No account is created by sending.
3. **A logged-in customer uses the same page.** Name and mobile come from the account. Scanning the shop QR, opening the link, or adding the shop all open this note for that shop.
4. **The shop decides.** Accept or reject. A question is a phone call. The app stores no chat.
5. **Then the shop marks Delivered or Picked up and creates one bill** for a final amount. Payment is Cash, UPI, or Udhaar. Udhaar is stored as Credit. It is not a khata.
6. **A transporter business uses the same note.** Accept, then Create Bilty instead of Create Bill. The customer does not fill vehicle, driver, or freight. The transporter fills those on the bilty they already have.
7. **One open request per mobile per shop.** Sending again while one is still open adds the new lines to it.
8. **If that mobile later creates an account, attach the note and its bill** to that user so it shows in My Bills. Until then the shop still has the bill.
9. **The walk-in bill stays untouched.** No catalogue, stock, maps, or payment collection. Location is one text line, not a map pin. Keep the current type sizes and 16px inputs.

## 2. Worked example

Sharma Kirana sends Sandeep the shop link. Sandeep has no MyBill account. He sees the shop name, address, and mobile. He writes aata 2 kg, rice 2 kg, sugar 4 kg, his name, his mobile, a location such as "Lane 3, near Hanuman mandir", and Delivery. He sends it.

The shop opens Orders, sees Sandeep, the number, the location, Delivery, and the list. They call if they need to. They accept. They mark it delivered, enter ₹500, choose UPI, Cash, or Udhaar, and save the bill.

A transporter shares the same kind of link. The sender writes what needs to move, a phone number, and a location. The transporter accepts and creates a bilty from that note.

If Sandeep later joins MyBill with that mobile, the note and the bill are already his.

## 3. Leave these out

- A private note that exists before a shop is chosen
- Forcing login or install before the first order
- A product catalogue, item rates, or a quote the customer confirms
- Stored messages
- A map, live location, or a delivery person account
- Khata or a running udhaar balance
- Collecting payment on the public page
- Creating a shop from the link
- A second order form for transporters
- Staff logins, SMS, and push
- Any change to the walk-in bill, spending math, or bilty fields

## 4. The public page

`/b/{token}` shows the business name, type, mobile, and address, then Place an order.

The form is one screen:

- Lines: name, quantity, optional unit. At least one line. Sandeep's list is aata 2 kg, rice 2 kg, sugar 4 kg.
- Customer name
- Mobile
- Location, one line, optional for pickup and useful for delivery
- Preference: Delivery or Pickup
- One optional note
- Send order

Sending creates the request with status `open`. The guest sees "Sent to {shop}" and the shop phone, with Call. They do not get an account, a password, or a public page of their own.

If they are logged in, name and mobile are filled and the note stores `customer_user_id`.

## 5. The record

`orders`: `id`, `business_id`, `customer_user_id` empty for a guest, `customer_name`, `customer_mobile`, `location`, `preference` of `delivery` or `pickup`, `number` such as `ORD-0001024` from the server, `status` of `open`, `accepted`, `rejected`, `delivered`, `picked_up`, `billed`, `customer_note`, `shop_note`, `document_id`, `created_at`, `updated_at`.

`order_lines`: name, quantity up to 3 decimal places, optional unit. No rate. No messages table.

The note is visible to the owning business and, when `customer_user_id` is set, to that user. A guest finds it only through the shop. There is no public order link to reopen later.

## 6. Shop Orders

Merchant nav becomes Home, Bills, Orders, Profile. Documents moves into merchant Profile. The transport list and Create Bilty stay as they are.

Orders shows name, mobile, preference, item count, and status. Opening it shows the lines, location, both notes, and Call.

On `open`: Accept or Reject, and one shop note that saves by itself.

On `accepted`: Delivered or Picked up, then Create bill. A transporter sees Create Bilty instead. Create Bilty opens the existing bilty form with the customer name, mobile, location, and lines copied in as goods. The transporter still enters freight and the trip.

Create bill is the quick bill: one amount, Cash, UPI, or Udhaar, idempotency key `order:{order_id}`. Udhaar is stored as Credit. The bill note includes the order number. The location stays on the order and is not printed on the bill.

If the mobile matches a user, write the wallet snapshot. If it does not, the bill still exists for the shop. When that mobile later registers, attach the note and the wallet copy.

## 7. Words on screen

- Place an order
- Send order
- Delivery
- Pickup
- Location
- Sent to {shop}
- Accept
- Reject
- Delivered
- Picked up
- Create bill
- Create Bilty
- Udhaar
- Call

Empty shop list: "No orders yet."

## 8. Tests

- A guest can send an order without a user row being created
- The order is visible only to that business
- A second send from the same mobile while one is open adds lines to it
- Accept locks the lines
- Create bill once writes one document
- Create bill again returns the same document
- A transporter accept offers Create Bilty and does not create a shop bill by itself
- Registering later with that mobile attaches the note
- A walk-in bill still saves on its own

## 9. Do not break

- Create Bill, Quick Bill, Speak Bill, Scan Paper Bill, and Create Bilty
- The public bill link and the business QR
- Spending, the wallet, and profile switch
- The current type sizes and the four-tab shell
