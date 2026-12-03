import { forward } from "../../src/gateway.ts";

export default (request: Request) => forward(request);

export const config = { path: "/*" };
