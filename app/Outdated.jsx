// Some parts of a page load when somebody opens them. A page that stayed open while Relay was
// updated asks for one that is no longer on the server. This stands in its place then, so
// that the rest of the page, with what is typed in it, stays as it is:
//   dynamic(() => import("./Part").catch(outdated), { ssr: false })
import Modal from "./Modal";
export const outdated = () => ({ default: Outdated });
function Outdated({ close }) {
  const text = (
    <>
      <p role="alert">
        This part of the page could not be loaded. Relay may have been updated
        since you opened the page, or your connection was interrupted. Save what
        you are working on, then load the page again.
      </p>
      <button type="button" onClick={() => location.reload()}>
        Load the page again
      </button>
    </>
  );
  return close ? (
    <Modal title="Load the page again" close={close}>
      {text}
    </Modal>
  ) : (
    text
  );
}
