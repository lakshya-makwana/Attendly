/**
 * Builds the request body for creating (POST /workers) or editing (PUT /workers/:id) a worker.
 *
 * On edit, daily_wage is sent ONLY when the user actually changed it. The backend treats any
 * daily_wage on PUT as "new rate effective today", and the prefilled value is the worker's cached
 * rate, which can lag behind a scheduled (future-dated) raise. Sending it unchanged when only the
 * name or phone was edited would therefore write the old rate back over that raise.
 */
export const buildWorkerPayload = (formData, editingWorker) => {
  const payload = {
    name: formData.name.trim(),
    phone: formData.phone.trim() || null,
  };
  const newWage = parseFloat(formData.daily_wage);

  if (!editingWorker) {
    payload.daily_wage = newWage;
    if (formData.effective_from) payload.effective_from = formData.effective_from;
    return payload;
  }

  if (newWage !== parseFloat(editingWorker.daily_wage)) {
    payload.daily_wage = newWage;
  }
  return payload;
};
