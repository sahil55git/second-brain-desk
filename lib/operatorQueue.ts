let operator = "";
export function setOperator(name: string) {
  operator = name;
}
export function currentOperator() {
  return operator;
}
export function personalKey(key: string) {
  return operator
    ? key + ":" + encodeURIComponent(operator)
    : key + ":signed-out";
}
export function operatorHeaders() {
  return operator
    ? { "x-desk-operator": encodeURIComponent(operator) }
    : ({} as Record<string, string>);
}

// Keep the same ID through a lost response, including refresh in the same tab.
const inFlight = new Set<string>();
export async function postWithRetry(url: string, init: RequestInit) {
  const login = currentOperator();
  if (!login) throw Error("Wait for sign-in before saving.");
  const payload = String(init.body);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([login, url, payload])),
  );
  const key =
    "desk-attempt:" +
    Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  if (inFlight.has(key)) throw Error("Save already in progress.");
  inFlight.add(key);
  try {
    const clientId =
      sessionStorage.getItem(key) ||
      "c" + crypto.randomUUID().replaceAll("-", "");
    sessionStorage.setItem(key, clientId);
    const r = await fetch(url, {
      ...init,
      redirect: "error",
      headers: {
        ...init.headers,
        "x-desk-operator": encodeURIComponent(login),
      },
      body: JSON.stringify({ ...JSON.parse(payload), clientId }),
    });
    if (r.ok && (await r.clone().json()).data?.id)
      sessionStorage.removeItem(key);
    return r;
  } finally {
    inFlight.delete(key);
  }
}
