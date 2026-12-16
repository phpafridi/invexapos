// The tours, written for a first-time shop owner. Plain words, one idea per step. HTML allowed in `body`.
export type TourStep = { selector?: string; index?: number; title: string; body: string }
export type Tour = { key: string; title: string; steps: TourStep[] }
type Ctx = { restaurant: boolean; serials: boolean; demo: boolean; food?: boolean }

const foodDashboard: Tour = { key: 'dashboard', title: 'Welcome', steps: [
  { title: '👋 Welcome to your restaurant!', body: 'This short tour shows where everything is. It takes 1 minute. Open it again any time with the <b>Help</b> button at the top.' },
  { selector: '[data-testid=restaurant-live]', title: 'Your restaurant right now', body: 'Busy tables, kitchen tickets, deliveries on the road and riders on duty — live. Tap a box to open that screen. Red means something is late.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/restaurant"], [data-testid=dock-restaurant]', title: '🍽️ Tables & Orders', body: 'Take dine-in, takeaway and delivery orders here, send them to the kitchen and take payment.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/restaurant/kitchen"]', title: '🔥 Kitchen Screen', body: 'Open this on a TV or tablet in the kitchen. New orders beep; cooks tap each dish when it is done.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/restaurant/delivery"]', title: '🛵 Delivery & Riders', body: 'Every delivery from kitchen to door. Choose the rider, send it out, see who is free and the cash each rider holds.' },
  { selector: 'ul.sidebar-menu, [data-testid=dock]', title: 'The rest of your menu', body: '<b>Menu &amp; Recipes</b> (dishes, prices, food cost), <b>Stock &amp; Purchase</b> (ingredients, suppliers, wastage), <b>Money &amp; Reports</b> (sales, expenses, profit) and <b>Settings</b> (tables, staff, printers).' },
  { selector: '[data-testid=demo-guide]', title: '✅ Your checklist', body: 'Follow these steps in order. Each one ticks itself when you do it.' },
  { selector: '[data-testid=tour-help]', title: '❓ Help on every screen', body: 'Stuck? Press <b>Help</b> on any screen and it shows you how that screen works.' },
] }

const kitchen: Tour = { key: 'kitchen', title: 'Kitchen Screen', steps: [
  { title: 'The kitchen screen', body: 'Orders arrive here the moment a waiter presses <b>Send to kitchen</b>. Put this screen on a TV or tablet and press <b>Full screen</b>.' },
  { selector: '[data-testid=kds-col-new]', title: 'New', body: 'New tickets appear here with a beep. Each shows the table (or Takeaway / Delivery), the waiter and a timer. Press <b>Start</b> when you begin cooking.' },
  { selector: '[data-testid=kds-col-cooking]', title: 'Cooking', body: 'Tap each dish when it is done. When every dish is done the ticket moves to <b>Ready</b> by itself. The timer turns <b style="color:#d97706">amber</b>, then <b style="color:#dc2626">red</b> when it is late.' },
  { selector: '[data-testid=kds-col-ready]', title: 'Ready', body: 'The waiter sees 🔔 on the table. Press <b>Served</b> (or <b>Given to rider</b>) when it leaves the kitchen. <b>Recall</b> brings a ticket back if you pressed Ready by mistake.' },
  { selector: '[data-testid=kds-allday]', title: 'Σ All day', body: 'How many of each dish are still to cook — e.g. 6 × Naan across all tables — so you can cook them together.' },
  { title: 'Watch for these', body: '<b>➕ ADD-ON</b> = more items for a table already cooking. <b>VOID</b> in red = do not make it. A yellow note = the customer’s request (no onion, extra spicy). <b>ORDER CANCELLED</b> = stop.' },
] }

const delivery: Tour = { key: 'delivery', title: 'Delivery & Riders', steps: [
  { title: 'Delivery board', body: 'Every delivery moves left to right: <b>In the kitchen → Ready → On the road → Delivered</b>.' },
  { selector: '[data-testid=disp-col-ready]', title: 'Send it out', body: 'When the kitchen finishes, the order moves here. Choose a rider (you see who is free) and press <b>Send out</b>. The rider gets it on their phone with a sound.' },
  { selector: '[data-testid=disp-col-out]', title: 'On the road', body: 'Shows the rider and how long ago they left. Red = late. The rider presses Delivered on their phone; you can press it here too.' },
  { selector: '[data-testid=rider-panel]', title: 'Riders', body: 'Green = on duty. You see who is free, where they were last seen and the cash each one holds. Press <b>Cash received</b> when they hand it in.' },
  { title: 'Exact location', body: 'No pin for an order? Press <b>Ask location</b>: WhatsApp opens with a message and a link. The customer taps it and their exact location reaches the rider’s map.' },
] }

const rider: Tour = { key: 'rider', title: 'Rider App', steps: [
  { selector: '[data-testid=rider-duty]', title: 'Start your shift', body: 'Press <b>ON DUTY</b> when you start. The shop can then give you deliveries, and sees where you are while you are on duty.' },
  { title: 'Your deliveries', body: 'New deliveries ring and vibrate. Each one shows the address, what to collect, and buttons to <b>Navigate</b>, <b>Call</b> and <b>WhatsApp</b> the customer.' },
  { title: 'Pick up → Deliver', body: 'Press <b>I picked it up</b> when you leave. At the door, tap the note the customer gave — the app tells you the change — then <b>Delivered</b>. Customer not there? Press <b>Couldn’t deliver</b>.' },
  { selector: '[data-testid=rider-cash]', title: 'Cash to hand in', body: 'All the cash you collected. Give it to the shop at the end of the shift — they press Cash received.' },
] }

const dashboard = (c: Ctx): Tour => c.food ? foodDashboard : ({ key: 'dashboard', title: 'Welcome', steps: [
  { title: '👋 Welcome to your shop!', body: 'This short tour shows where everything is. It takes 1 minute. You can open it again any time with the <b>Help</b> button at the top.' },
  { selector: 'ul.sidebar-menu, [data-testid=dock]', title: 'Your menu', body: 'Everything is in a few groups: <b>Sales</b> (selling), <b>Purchase</b> (buying stock, suppliers), <b>Products</b> (your items, categories, stock, barcodes) and <b>Settings</b> (your shop, staff, printer). Need more screens? Press <b>More options</b> at the bottom.' },
  ...(c.restaurant ? [{ selector: 'ul.sidebar-menu a[href="/dashboard/restaurant"], [data-testid=dock-restaurant]', title: '🍽️ Restaurant', body: 'Tables, takeaway and delivery orders, kitchen tickets and the waiter app are here.' }] : []),
  { selector: 'ul.sidebar-menu a[href="/dashboard/order-process/new-order"], [data-testid=dock-sales]', title: '🛒 New Sale', body: 'Use this to sell. Scan a barcode or type a product name, enter the money received and press <b>Complete Sale</b>. The receipt prints.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/manage-purchase/purchase/new-purchase"], [data-testid=dock-purchase]', title: '🚚 New Purchase', body: 'When stock arrives from a supplier, record it here. Your stock goes up by itself.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/product/add-product"], ul.sidebar-menu a[href="/dashboard/product/manage-product"], [data-testid=dock-products]', title: '📦 Products', body: 'Your items live under <b>Products</b>: add products, make categories, see stock and print barcode labels. Sample products in the demo end with “(sample)”.' },
  { selector: '[data-testid=demo-guide]', title: '✅ Your checklist', body: 'Follow these steps in order. Each one ticks itself when you do it. Press a step to go straight to that screen.' },
  { selector: '[data-testid=subscription-chip], .subscription-chip', title: '⏰ Your demo time', body: 'This shows how long your free demo lasts. Choose a plan any time to keep everything you entered.' },
  { selector: '[data-testid=look-button]', title: '🎨 Make it yours', body: 'Press <b>Look</b> to change the colours and choose how the menu shows: a dock at the bottom, a dock that hides itself, or the classic sidebar.' },
  { selector: '[data-testid=tour-help]', title: '❓ Help on every screen', body: 'Stuck? Press <b>Help</b> on any screen and it shows you how that screen works.' },
] })

const newSale = (c: Ctx): Tour => ({ key: 'new-sale', title: 'Making a sale', steps: [
  { title: 'Making a sale', body: 'Selling takes 3 steps: <b>add items → enter money received → Complete Sale</b>. Let’s look at each part.' },
  { selector: '.pos-search-wrap', title: '1. Find the product', body: 'Scan the barcode, or type part of the name (try <b>DEMO</b> in the demo) and press <b>Enter</b>. Press <b>F2</b> any time to jump here.' },
  { selector: '[data-testid=touch-toggle]', title: 'Touch screen?', body: 'On a tablet or touch screen press <b>Touch ON</b>: you get big product buttons and a number pad.' },
  { selector: '.pos-cart-area', title: '2. Your bill', body: 'Items appear here. Use <b>+ / −</b> to change quantity and the bin to remove an item. Click a price to change it.' },
  ...(c.serials ? [{ selector: '.pos-cart-area', title: '📱 IMEI / serial', body: 'Type or scan the IMEI / serial number under each phone. It prints on the receipt with the warranty date, and <b>Warranty Check</b> finds the sale later.' }] : []),
  { selector: '.pos-customer-row', title: 'Customer (optional)', body: 'Leave it as walk-in, or pick a customer to keep their history and loyalty points. You can add a new customer from here too.' },
  { selector: '.pos-payment-btns', title: 'How they paid', body: 'Cash, card, Easypaisa / JazzCash… pick one.' },
  { selector: '.pos-paid-big', title: '3. Money received', body: 'Type how much the customer gave you. The <b>change</b> to give back is shown below. <b>F4</b> jumps here.' },
  { selector: '.pos-submit', title: 'Complete Sale', body: 'Press this (or <b>F12</b>). Stock goes down, the sale is saved and the receipt prints. That’s it! 🎉' },
  { selector: '.pos-hint-toggle', title: 'Keyboard shortcuts', body: 'Fast sellers use the keyboard. This shows all shortcuts.' },
] })

const newPurchase: Tour = { key: 'new-purchase', title: 'Buying stock', steps: [
  { title: 'Recording stock you bought', body: 'When goods arrive: <b>choose supplier → add items with quantity and cost → Save</b>. Your stock goes up by itself.' },
  { selector: '.pur-search-wrap', title: 'Add the items', body: 'Scan or type the product name. Not in the list yet? Add it first in <b>Products → Add Product</b>.' },
  { selector: '[data-testid=touch-toggle]', title: 'Touch screen?', body: 'Press <b>Touch ON</b> for big product buttons.' },
  { selector: '.pur-left', title: 'Quantities and cost', body: 'Type how many you received and what you paid for each. The total is worked out for you.' },
  { selector: '.pur-right', title: 'Supplier and payment', body: 'Pick the supplier, the date, and how much you paid now (the rest is recorded as owed to the supplier).' },
  { selector: '.pur-submit', title: 'Save', body: 'Press <b>Save</b>. Done — check <b>Stock Report</b> to see the new stock.' },
] }

const addProduct: Tour = { key: 'add-product', title: 'Adding a product', steps: [
  { title: 'Adding your own product', body: 'Only 3 things are needed: <b>name, selling price, and how many you have</b>. Everything else is optional.' },
  { selector: '.ap-card', index: 0, title: '1. Name and code', body: 'Type the product name. The code can be the barcode — scan it into the box — or leave the one we suggest.' },
  { selector: '.ap-card', index: 1, title: '2. Prices', body: '<b>Buying price</b> is what you pay; <b>selling price</b> is what the customer pays. Your profit = the difference.' },
  { selector: '.ap-card', index: 2, title: '3. Stock', body: 'How many you have now, and when to warn you that it is running low.' },
  { selector: '.ap-card', index: 3, title: 'Optional extras', body: 'Picture, size / colour, expiry date, warranty… only if you need them.' },
  { selector: '.ap-submit', title: 'Save', body: 'Press <b>Save Product</b>. It is ready to sell straight away.' },
] }

const restaurant: Tour = { key: 'restaurant', title: 'Restaurant', steps: [
  { title: 'Running tables', body: 'Tap a table → tap dishes → <b>Send to kitchen</b> → when they finish, <b>Pay</b>. Takeaway and delivery work the same way.' },
  { selector: '[data-testid=rest-table]', title: 'Tables', body: 'White = free. Yellow = busy (shows the bill and minutes). A red edge means items not sent to the kitchen yet; 🔔 means the food is ready.' },
  { selector: '[data-testid=new-takeaway]', title: 'Takeaway', body: 'For a takeaway order — name and phone are optional.' },
  { selector: '[data-testid=new-delivery]', title: 'Delivery', body: 'For delivery — enter the phone and address. Then follow it on <b>Delivery &amp; Riders</b>: choose a rider and send it out.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/restaurant/waiter"]', title: 'Waiter app', body: 'Waiters open this on their phone browser: they take orders at the table and send them to the kitchen.' },
  { selector: 'ul.sidebar-menu a[href="/dashboard/restaurant/setup"]', title: 'Set up tables', body: 'Add your tables, areas, service charge and the kitchen printer here first.' },
] }

const products: Tour = { key: 'products', title: 'Products', steps: [
  { title: 'Your products', body: 'All your products with price and stock. Use the search box to find one; press the edit button to change price or details.' },
  { selector: 'a[href="/dashboard/product/add-product"]', title: 'Add a product', body: 'Press here to add a new product.' },
] }

const shopDetails: Tour = { key: 'shop-details', title: 'Shop details', steps: [
  { title: 'Your receipt details', body: 'Your shop name, address, phone and logo print on every receipt. Fill them in once.' },
  { selector: '[data-testid=business-type-card]', title: 'Type of business', body: 'Wrong type? Change it here — it adds the right screens. Nothing you entered is removed.' },
] }

const staff: Tour = { key: 'staff', title: 'Staff', steps: [
  { title: 'Your staff', body: 'Give each salesperson their own login. Then tick only the screens they need — e.g. just <b>New Sale</b>. Every action is recorded with their name.' },
] }

const warranty: Tour = { key: 'warranty', title: 'Warranty Check', steps: [
  { selector: '[data-testid=serial-search]', title: 'Check a warranty', body: 'Scan or type the IMEI / serial (at least the last 4 digits) and press <b>Check</b>. You see when it was sold, to whom, and whether it is still in warranty.' },
] }

export function tourFor(pathname: string, c: Ctx): Tour | null {
  const p = pathname.replace(/\/+$/, '')
  if (p === '/dashboard') return dashboard(c)
  if (p === '/dashboard/order-process/new-order') return newSale(c)
  if (p === '/dashboard/manage-purchase/purchase/new-purchase') return newPurchase
  if (p === '/dashboard/product/add-product') return addProduct
  if (p === '/dashboard/product/manage-product') return products
  if (p === '/dashboard/restaurant' && c.restaurant) return restaurant
  if (p === '/dashboard/restaurant/kitchen' && c.restaurant) return kitchen
  if (p === '/dashboard/restaurant/delivery' && c.restaurant) return delivery
  if (p === '/dashboard/restaurant/rider' && c.restaurant) return rider
  if (p === '/dashboard/settings/business-profile') return shopDetails
  if (p === '/dashboard/employee/employee-list') return staff
  if (p === '/dashboard/order-process/warranty') return warranty
  return null
}
