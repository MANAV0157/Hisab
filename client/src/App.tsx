import { Route, Switch } from "wouter";
import Home from "./pages/Home";
import Dashboard from "./pages/Dashboard";
import Report from "./pages/Report";
import NotFound from "./pages/NotFound";

// Accounts are off (the requirements explicitly ask for no login). Routes:
//   /                       person selection (add / rename / remove people)
//   /p/:personId            that person's dashboard
//   /p/:personId/report     that person's PDF report
// The catch-all is the LAST entry, since wouter renders the first match.
export default function App() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/p/:personId/report" component={Report} />
      <Route path="/p/:personId" component={Dashboard} />
      <Route component={NotFound} />
    </Switch>
  );
}
