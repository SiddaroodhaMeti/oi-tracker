import { Pipe, PipeTransform } from '@angular/core';
import { compact, istTime, signed } from '../format';

/** {{ 125000 | compact }} → 1.25L ;  {{ 1500 | compact: true }} → +1.5K */
@Pipe({ name: 'compact' })
export class CompactPipe implements PipeTransform {
  transform(value: number | null | undefined, withSign = false): string {
    return compact(value, withSign);
  }
}

/** {{ 3.5 | signed }} → +3.50 */
@Pipe({ name: 'signed' })
export class SignedPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 2): string {
    return signed(value, decimals);
  }
}

/** {{ iso | istTime }} → 15:40 ;  {{ iso | istTime: true }} → 15:40:00 */
@Pipe({ name: 'istTime' })
export class IstTimePipe implements PipeTransform {
  transform(value: string | null | undefined, withSeconds = false): string {
    return istTime(value, withSeconds);
  }
}
