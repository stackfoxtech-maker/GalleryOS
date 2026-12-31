import { APPROVED } from "../../../lib/legal";

export const Draft = () => (APPROVED ? null : <p className="banner banner-warn">Draft. A lawyer has not approved this text yet, so it is not in force.</p>);
