import type { GetServerSideProps } from "next";
import { isAssetPath } from "@/services/resolve-route";
import { landerServerSideProps, pathFromParams } from "../server/lander-props";
import Index from "./index";

// Every path except "/" (pages/index.tsx): same page, same props. Which
// lander a path shows is decided by the domain's routes, not by this app.
export default Index;

export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const path = pathFromParams(ctx.params?.path);
  // Files (favicon.ico, robots.txt, ...) are never landers: skip the blob read.
  if (isAssetPath(path)) return { notFound: true };
  return landerServerSideProps(ctx, path);
};
