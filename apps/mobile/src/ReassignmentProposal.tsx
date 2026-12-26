import { useNativeTheme } from "./native-theme";
import { Text, View } from "react-native";
import type { Locale } from "./strings";

export function ReassignmentProposal({
  patch,
  locale,
}: {
  patch: unknown;
  locale: Locale;
}) {
  const { themed } = useNativeTheme();
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const value = (patch as { reassignment?: unknown }).reassignment;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { assignmentId, targetAssigneeId } = value as {
    assignmentId?: unknown;
    targetAssigneeId?: unknown;
  };
  if (typeof assignmentId !== "string" || typeof targetAssigneeId !== "string")
    return null;
  const es = locale === "es-MX";
  return (
    <View>
      <Text style={themed.text}>
        {es ? "Reasignación propuesta" : "Proposed reassignment"}
      </Text>
      <Text style={themed.text}>
        {es ? "Asignación" : "Assignment"}: {assignmentId}
      </Text>
      <Text style={themed.text}>
        {es ? "Colaborador de destino" : "Destination collaborator"}:{" "}
        {targetAssigneeId}
      </Text>
    </View>
  );
}
