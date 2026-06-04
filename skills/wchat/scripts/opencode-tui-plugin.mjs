import { fileURLToPath } from "node:url";

const wchatScript = fileURLToPath(new URL("./wchat.mjs", import.meta.url));

function currentSession(api) {
  const route = api.route?.current;
  if (route?.name === "session" && route.params?.sessionID) return route.params.sessionID;
  return "current";
}

export default {
  id: "wchat",
  async tui(api) {
    api.command.register(() => {
      const session = currentSession(api);
      const cwd = process.cwd();
      return [
        {
          title: "WChat Login",
          value: `Run: node ${JSON.stringify(wchatScript)} login --agent opencode --session ${JSON.stringify(session)} --cwd ${JSON.stringify(cwd)}`,
          description: "Login to WeChat ClawBot and start the WChat bridge.",
          category: "WChat",
          slash: { name: "wchat_login" },
        },
        {
          title: "WChat Logout",
          value: `Run: node ${JSON.stringify(wchatScript)} logout`,
          description: "Remove WChat credentials and stop the bridge.",
          category: "WChat",
          slash: { name: "wchat_logout" },
        },
      ];
    });
  },
};
