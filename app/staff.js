// The screens of the staff's app that a store page never shows. app/page.jsx is both, so it
// asks for them by itself (`bring`) and a visitor does not wait for them. What the store
// shows too, or what a helper of both uses, is imported there as usual: names-test.mjs finds
// a `staff.` that the store could reach.
export {
  CustomerList,
  customerSheet,
  CustomerValue,
  OrderHistory,
  OtherRecord,
  others,
} from "./Customers";
export {
  AddCharge,
  ChangeReturn,
  LowerPrice,
  ClashList,
  HandOver,
  ChangeDate,
  Money,
  NotHandedOver,
  RecordDeposit,
} from "./OrderLife";
export { Cards, Agreement, Workspace, SignIn } from "./Workspace";
export { Modules, ModuleForm, moduleForm, OrderTools } from "./Modules";
export { Reports, CsvImport, download, Options } from "./Advanced";
export { default as Emails, EmailHistory, OrderMessages } from "./Emails.jsx";
export { CustomerPaper, PaperHead, Printed } from "./Paper";
export { ItemTimes, OrderDelivery } from "./Operations";
export { default as ItemType, KeptStock } from "./ItemType";
export { Fields, PrintedFields } from "./Fields";
export { ListFields } from "./Sections.jsx";
export { OrderCrews } from "./Crews";
export { default as Connections } from "./Connections";
export { default as CountBack } from "./Returns";
export { default as Crew } from "./Crew";
export { default as Pick } from "./Pick";
export { default as Run } from "./Run";
export { saveFile } from "./save";
export { default as Stock } from "./Stock";
export { default as TextHistory } from "./TextHistory";
export { default as Todo } from "./Todo";
export { default as Unmoved } from "./Unmoved";
export { default as Visitors } from "./Visitors";
export { default as WordSettings } from "./Words.jsx";
