/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";

/**
 * Whether a form differs from what it held when the user first touched it. Taking that moment as
 * the start leaves out whatever the page filled in by itself while loading.
 */
export function useFormDirty(snapshot: () => unknown, ready = true) {
  const [start, setStart] = useState<string>();
  const [, setRevision] = useState(0);
  const touch = () => {
    if (ready && start === undefined) setStart(JSON.stringify(snapshot()));
  };
  return {
    dirty: start !== undefined && start !== JSON.stringify(snapshot()),
    touch,
    /** For an element around the form: it is reached before the first edit is. */
    watch: { onPointerDownCapture: touch, onKeyDownCapture: touch },
    /** For `Form.onValuesChange`, which does not render the page by itself. */
    changed: () => setRevision((revision) => revision + 1),
    /** After a save that stays on the page. */
    saved: () => setStart(undefined),
  };
}
