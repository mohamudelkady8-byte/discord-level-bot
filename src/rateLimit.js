// بيسمح بعدد `limit` مرات خلال `windowMs` لكل مفتاح
// بيرجّع 0 لو مسموح، أو عدد الثواني اللي لازم يستناها
const buckets = new Map();

export function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  let bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }

  if (bucket.count >= limit) {
    return Math.ceil((bucket.resetAt - now) / 1000);
  }

  bucket.count++;
  return 0;
}

// تنضيف المفاتيح القديمة عشان الذاكرة ما تكبرش
setInterval(() => {
  const now = Date.now();

  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
}, 60_000).unref();
