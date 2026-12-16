'use server'
import { prisma } from '@/lib/prisma'

/** Products made from a recipe (restaurant dishes). They have no stock of their own — their ingredients do. */
export async function FetchRecipeDishes(): Promise<number[]> {
  try {
    const rows = await prisma.tbl_recipe.findMany({ select: { dish_id: true }, distinct: ['dish_id'] })
    return rows.map(r => r.dish_id)
  } catch { return [] }
}
