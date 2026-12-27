// Vercel entry point. vercel.json sends /webhook/* here.
import { createApp, storeFromEnv } from '../../server/app.mjs'

const handle = createApp({ store: storeFromEnv() })
export { handle as GET, handle as POST, handle as OPTIONS }
