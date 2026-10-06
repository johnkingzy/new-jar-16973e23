import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/p/$token/")({
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/p/$token/activity",
      params: { token: params.token },
      search,
    });
  },
});
