import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";

const serviceName = "/cakewalk/reminders/supabase-service-role";
const privateName = "/cakewalk/reminders/vapid-private";

export function createSecretLoader(
  client: Pick<SSMClient, "send">,
  now = Date.now,
) {
  let cached: { serviceRoleKey: string; privateKey: string } | undefined;
  let expires = 0;

  return async function load() {
    if (cached && now() < expires) return cached;
    try {
      const { Parameters = [] } = await client.send(
        new GetParametersCommand({
          Names: [serviceName, privateName],
          WithDecryption: true,
        }),
        { abortSignal: AbortSignal.timeout(5000) },
      );
      function read(name: string) {
        return Parameters.find(
          (item) => item.Name === name && item.Type === "SecureString",
        )?.Value?.trim();
      }
      const serviceRoleKey = read(serviceName);
      const privateKey = read(privateName);
      if (!serviceRoleKey || !privateKey) throw new Error();
      cached = { serviceRoleKey, privateKey };
      expires = now() + 300_000;
      return cached;
    } catch {
      throw new Error("Unable to load reminder secrets from SSM");
    }
  };
}

export const loadSecrets = createSecretLoader(new SSMClient({ maxAttempts: 2 }));
