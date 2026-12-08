/** Display-friendly sequential number. Assigned atomically in the receipt transaction. */
export function formatReceiptNumber(sequence:number):string{
  if(!Number.isSafeInteger(sequence)||sequence<1||sequence>2147483647)
    throw new Error('Số thứ tự phiếu nhập không hợp lệ.');
  return 'NK-'+String(sequence).padStart(6,'0');
}
