// Pure money helpers — safe for the browser and the server.
export const r2 = (n: number) => Math.round(n * 100) / 100

/** Expense categories offered in every business; kitchens and bakeries also get "Ingredients". */
export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Electricity', 'Gas', 'Water', 'Internet & Phone', 'Ingredients', 'Packing material', 'Repairs', 'Transport / Fuel', 'Marketing', 'Cleaning', 'Shop supplies', 'Tea & refreshments', 'Bank charges', 'Other']

/** Expense categories that are really the cost of what was sold (simple ingredient mode). */
export const INGREDIENT_CATEGORIES = ['ingredients', 'raw material', 'kitchen supplies', 'groceries']
export const isIngredientCategory = (c: string) => INGREDIENT_CATEGORIES.includes(c.trim().toLowerCase())

/** Salary maths for one person and month: what is still owed. */
export function salaryDue(x: { salary: number; bonus: number; deduction: number; advance: number; paid: number }) {
  const earned = r2(x.salary + x.bonus - x.deduction)
  return { earned, due: r2(earned - x.advance - x.paid) }
}

export const thisMonthPk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d).slice(0, 7)
export const todayPk = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
