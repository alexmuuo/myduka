import { useEffect, useState } from "react";
import { loadBusinessAccess } from "./businessAccess";

// ready is false until the first answer arrives. access is null when it could
// not be read (no membership, or the request failed): callers must then show
// everything and let the backend refuse what is not allowed.
export default function useBusinessAccess() {
  const [state, setState] = useState({ ready: false, access: null });

  useEffect(() => {
    let active = true;

    loadBusinessAccess()
      .then((access) => {
        if (active) setState({ ready: true, access });
      })
      .catch(() => {
        if (active) setState({ ready: true, access: null });
      });

    return () => {
      active = false;
    };
  }, []);

  return state;
}
