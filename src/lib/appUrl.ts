import { setting } from './platformSettings'
/** Public https origin of this deployment (no trailing slash). Gateways send customers and callbacks here. */
export function appUrl(): string {
  return (setting('APP_URL') || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/+$/, '')
}
