import { ConfirmProvider } from "../../src/ConfirmDialog";
import { RoleProfiles } from "../../src/RoleProfiles.jsx";

export function RoleProfilesWithConfirm(props) {
  return (
    <ConfirmProvider>
      <RoleProfiles {...props} />
    </ConfirmProvider>
  );
}
