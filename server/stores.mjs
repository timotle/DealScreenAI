// Where the daily counts and the team pipeline are kept. replace() writes only if nobody else wrote first.
import fs from 'fs'

export function memoryStore(data = new Map()) {
  return {
    get: async key => data.get(key) ?? null,
    replace: async (key, before, after) => {
      if ((data.get(key) ?? null) !== before) return false
      data.set(key, after)
      return true
    },
  }
}

/** One JSON file. For a single server process, such as your own computer. */
export function fileStore(file) {
  const data = new Map(fs.existsSync(file) ? Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))) : [])
  const memory = memoryStore(data)
  return {
    get: memory.get,
    replace: async (key, before, after) => {
      if (!await memory.replace(key, before, after)) return false
      fs.writeFileSync(file + '.tmp', JSON.stringify(Object.fromEntries(data)))
      fs.renameSync(file + '.tmp', file)
      return true
    },
  }
}

/** Upstash Redis over HTTP, for hosts such as Vercel that keep nothing between requests. */
export function redisStore(url, token, prefix = 'dealscreen:') {
  const command = async (...args) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(args), signal: AbortSignal.timeout(10000) })
    const out = await res.json()
    if (!res.ok || out.error) throw new Error(`The store answered ${res.status}`)
    return out.result
  }
  // The comparison and the write are one step inside Redis. An empty string stands for "no value yet".
  const script = "if (redis.call('GET', KEYS[1]) or '') == ARGV[1] then redis.call('SET', KEYS[1], ARGV[2]) return 1 end return 0"
  return {
    get: key => command('GET', prefix + key),
    replace: async (key, before, after) => await command('EVAL', script, '1', prefix + key, before ?? '', after) === 1,
  }
}
