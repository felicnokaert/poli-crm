// Para las pruebas: Clasificar dentro de ConfirmProvider en el MISMO paquete (load-jsx arma cada módulo por separado).
import { ConfirmProvider } from "../../src/ConfirmDialog.jsx";
import { StockClasificar } from "../../src/StockClasificar.jsx";

export function ClasificarConConfirm(props) {
  return <ConfirmProvider><StockClasificar {...props} /></ConfirmProvider>;
}
