import { MobileApp } from "./src/MobileApp";

/** The build host must set an approved HTTPS API origin. */
export default function App() {
  return <MobileApp apiOrigin={process.env.EXPO_PUBLIC_API_ORIGIN ?? ""} />;
}
