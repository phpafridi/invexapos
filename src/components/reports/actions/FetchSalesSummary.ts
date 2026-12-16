'use server'

// The Sales Summary uses exactly the same after-refund amounts as the Sales Report.
import FetchSalesReport, { SalesReportRow as Row } from './FetchSalesReport'

export type SalesReportRow = Row

export default async function FetchSalesSummary(startDate: string, endDate: string): Promise<SalesReportRow[]> {
  return FetchSalesReport(startDate, endDate)
}
