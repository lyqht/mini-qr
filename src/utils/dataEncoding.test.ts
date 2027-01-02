import { describe, it, expect } from 'vitest'
import {
  canEditPayNowData,
  generateTextData,
  generateUrlData,
  generateEmailData,
  generatePhoneData,
  generateSmsData,
  generateWifiData,
  generateVCardData,
  generateLocationData,
  generateEventData,
  generateEpcData,
  generatePayNowData,
  normalizePayNowAmount,
  normalizePayNowProxy,
  detectDataType,
  escapeVCard,
  escapeWiFi,
  escapeICal,
  formatDateTimeLocal
} from './dataEncoding'

describe('Data Encoding Functions', () => {
  it('generateTextData returns correct string', () => {
    expect(generateTextData({ text: 'Hello World' })).toBe('Hello World')
    expect(generateTextData({ text: '' })).toBe('')
  })

  it('generateUrlData formats URL correctly', () => {
    expect(generateUrlData({ url: 'example.com' })).toBe('https://example.com')
    expect(generateUrlData({ url: 'http://example.com' })).toBe('http://example.com')
    expect(generateUrlData({ url: 'https://example.com' })).toBe('https://example.com')
    expect(generateUrlData({ url: '' })).toBe('')
  })

  it('generateEmailData formats mailto string correctly', () => {
    expect(generateEmailData({ address: 'test@example.com' })).toBe('mailto:test@example.com')
    expect(generateEmailData({ address: 'test@example.com', subject: 'Hi' })).toBe(
      'mailto:test@example.com?subject=Hi'
    )
    expect(generateEmailData({ address: 'test@example.com', body: 'Hello there' })).toBe(
      'mailto:test@example.com?body=Hello%20there'
    )
    expect(
      generateEmailData({ address: 'test@example.com', cc: 'a@test.com', bcc: 'b@test.com' })
    ).toBe('mailto:test@example.com?cc=a%40test.com&bcc=b%40test.com')
    expect(
      generateEmailData({
        address: 'test@example.com',
        subject: 'Hi & Bye',
        body: 'Line 1\nLine 2'
      })
    ).toBe('mailto:test@example.com?subject=Hi%20%26%20Bye&body=Line%201%0ALine%202')
    expect(
      generateEmailData({ address: 'test@example.com', subject: 'Hello', cc: 'a@test.com' })
    ).toBe('mailto:test@example.com?subject=Hello&cc=a%40test.com')
    expect(generateEmailData({ address: '' })).toBe('')
  })

  it('generateEmailData handles multiple emails in CC/BCC correctly', () => {
    expect(
      generateEmailData({
        address: 'test@example.com',
        cc: 'cc1@test.com,cc2@test.com',
        bcc: 'bcc1@test.com,bcc2@test.com'
      })
    ).toBe(
      'mailto:test@example.com?cc=cc1%40test.com%2Ccc2%40test.com&bcc=bcc1%40test.com%2Cbcc2%40test.com'
    )
  })

  it('generatePhoneData formats tel string correctly', () => {
    expect(generatePhoneData({ phone: '+123456789' })).toBe('tel:+123456789')
    expect(generatePhoneData({ phone: '' })).toBe('')
  })

  it('generateSmsData formats SMSTO string correctly', () => {
    expect(generateSmsData({ phone: '+12345' })).toBe('SMSTO:+12345:')
    expect(generateSmsData({ phone: '+12345', message: 'Hello' })).toBe('SMSTO:+12345:Hello')
    expect(generateSmsData({ phone: '' })).toBe('')
  })

  it('generateWifiData formats WIFI string correctly', () => {
    expect(generateWifiData({ ssid: 'MyNet', encryption: 'WPA', password: 'pass123' })).toBe(
      'WIFI:T:WPA;S:MyNet;P:pass123;;'
    )
    expect(generateWifiData({ ssid: 'MyNet', encryption: 'WPA', password: 'pass;123"' })).toBe(
      'WIFI:T:WPA;S:MyNet;P:pass\\;123\\";;'
    ) // Escaping
    expect(generateWifiData({ ssid: 'MyNet', encryption: 'nopass' })).toBe(
      'WIFI:T:nopass;S:MyNet;;;'
    )
    expect(
      generateWifiData({ ssid: 'HiddenNet', encryption: 'WPA', password: 'abc', hidden: true })
    ).toBe('WIFI:T:WPA;S:HiddenNet;P:abc;H:true;;')
    expect(generateWifiData({ ssid: '', encryption: 'WPA' })).toBe('')
  })

  it('generateVCardData formats vCard string correctly', () => {
    expect(generateVCardData({ firstName: 'John', lastName: 'Doe' })).toBe(
      'BEGIN:VCARD\nVERSION:3.0\nN:Doe;John;;;\nFN:John Doe\nEND:VCARD'
    )
    expect(generateVCardData({ email: 'j.doe@example.com' })).toBe(
      'BEGIN:VCARD\nVERSION:3.0\nEMAIL:j.doe@example.com\nEND:VCARD'
    )

    // Test vCard 2.1 format
    expect(
      generateVCardData({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john.doe@example.com',
        phoneWork: '+1234567890',
        version: '2'
      })
    ).toBe(
      'BEGIN:VCARD\nVERSION:2.1\nN:Doe;John;;;\nFN:John Doe\nTEL;WORK;VOICE:+1234567890\nEMAIL;INTERNET:john.doe@example.com\nEND:VCARD'
    )

    // Test vCard 3.0 format
    expect(
      generateVCardData({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john.doe@example.com',
        phoneWork: '+1234567890',
        version: '3'
      })
    ).toBe(
      'BEGIN:VCARD\nVERSION:3.0\nN:Doe;John;;;\nFN:John Doe\nTEL;TYPE=WORK,VOICE:+1234567890\nEMAIL:john.doe@example.com\nEND:VCARD'
    )

    // Test vCard 4.0 format
    expect(
      generateVCardData({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john.doe@example.com',
        phoneWork: '+1234567890',
        version: '4'
      })
    ).toBe(
      'BEGIN:VCARD\nVERSION:4.0\nN:Doe;John;;;\nFN:John Doe\nTEL;TYPE=work,voice;VALUE=uri:tel:+1234567890\nEMAIL;TYPE=work:john.doe@example.com\nEND:VCARD'
    )
  })

  it('generateLocationData formats geo string correctly', () => {
    expect(generateLocationData({ latitude: 40.7128, longitude: -74.006 })).toBe(
      'geo:40.7128,-74.006'
    )
    expect(generateLocationData({ latitude: '40.7128', longitude: '-74.0060' })).toBe(
      'geo:40.7128,-74.0060'
    )
    expect(generateLocationData({ latitude: 'invalid', longitude: -74 })).toBe('')
  })

  it('generateEventData formats VCALENDAR string correctly', () => {
    const startTime = new Date(Date.UTC(2025, 0, 15, 10, 0, 0)) // Jan 15, 2025 10:00:00 UTC
    const endTime = new Date(Date.UTC(2025, 0, 15, 11, 0, 0)) // Jan 15, 2025 11:00:00 UTC
    const expectedStart = '20250115T100000Z'
    const expectedEnd = '20250115T110000Z'

    const result = generateEventData({ title: 'Meeting', startTime, endTime })
    expect(result).toContain('BEGIN:VCALENDAR')
    expect(result).toContain('VERSION:2.0')
    expect(result).toContain('BEGIN:VEVENT')
    expect(result).toContain('SUMMARY:Meeting')
    expect(result).toContain(`DTSTART:${expectedStart}`)
    expect(result).toContain(`DTEND:${expectedEnd}`)
    expect(result).toContain('DTSTAMP:') // Check if timestamp exists
    expect(result).toContain('END:VEVENT')
    expect(result).toContain('END:VCALENDAR')

    const resultStringDates = generateEventData({
      title: 'Party',
      startTime: '2024-12-25T18:00:00Z',
      endTime: '2024-12-25T22:00:00Z'
    })
    expect(resultStringDates).toContain('SUMMARY:Party')
    expect(resultStringDates).toContain('DTSTART:20241225T180000Z')
    expect(resultStringDates).toContain('DTEND:20241225T220000Z')
    expect(generateEventData({})).toContain('BEGIN:VCALENDAR')
  })

  it('generateEpcData formats a minimal EPC QR payload correctly', () => {
    const result = generateEpcData({ name: 'Jane Smith', iban: 'DE89 3704 0044 0532 0130 00' })
    expect(result).toBe('BCD\n002\n1\nSCT\n\nJane Smith\nDE89370400440532013000')
  })

  it('generateEpcData includes optional fields when provided', () => {
    const result = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      bic: 'deutdeff',
      amount: 25,
      purpose: 'gdds',
      remittanceText: 'Invoice 12345',
      version: '001'
    })
    expect(result).toBe(
      'BCD\n001\n1\nSCT\nDEUTDEFF\nJane Smith\nDE89370400440532013000\nEUR25.00\nGDDS\n\nInvoice 12345'
    )
  })

  it('generateEpcData prefers structured reference over unstructured text', () => {
    const result = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      remittanceReference: 'RF18539007547034',
      remittanceText: 'Invoice 12345'
    })
    expect(result).toContain('RF18539007547034')
    expect(result).not.toContain('Invoice 12345')
  })

  it('generateEpcData returns empty string when required fields are missing', () => {
    expect(generateEpcData({ name: '', iban: 'DE89370400440532013000' })).toBe('')
    expect(generateEpcData({ name: 'Jane Smith', iban: '' })).toBe('')
  })

  it('generateEpcData returns empty string for version 001 without a BIC', () => {
    expect(
      generateEpcData({ name: 'Jane Smith', iban: 'DE89370400440532013000', version: '001' })
    ).toBe('')
  })

  it('generateEpcData succeeds for version 002 without a BIC', () => {
    const result = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      version: '002'
    })
    expect(result).toBe('BCD\n002\n1\nSCT\n\nJane Smith\nDE89370400440532013000')
  })

  it('generateEpcData succeeds for version 001 when a BIC is provided', () => {
    const result = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      bic: 'DEUTDEFF',
      version: '001'
    })
    expect(result).toBe('BCD\n001\n1\nSCT\nDEUTDEFF\nJane Smith\nDE89370400440532013000')
  })

  it('generateEpcData strips newlines from the beneficiary name to prevent field shifting', () => {
    const clean = generateEpcData({ name: 'Jane Smith', iban: 'DE89370400440532013000' })
    const withNewline = generateEpcData({
      name: 'Jane\nSmith',
      iban: 'DE89370400440532013000'
    })

    expect(withNewline).not.toContain('Jane\nSmith')
    expect(withNewline.split('\n')).toHaveLength(clean.split('\n').length)
    expect(withNewline.split('\n')).toHaveLength(7)
    expect(withNewline.split('\n')[5]).toBe('Jane Smith')

    const detected = detectDataType(withNewline)
    expect(detected.type).toBe('epc')
    expect(detected.parsedData.name).toBe('Jane Smith')
    expect(detected.parsedData.iban).toBe('DE89370400440532013000')
  })

  it('generateEpcData strips CRLF from purpose, remittance and originator info fields', () => {
    const clean = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      purpose: 'GD',
      remittanceText: 'Invoice 12345',
      originatorInfo: 'Thanks'
    })
    const withCrlf = generateEpcData({
      name: 'Jane Smith',
      iban: 'DE89370400440532013000',
      purpose: 'G\r\nD',
      remittanceText: 'Invoice\r\n12345',
      originatorInfo: 'Thanks\r\na lot'
    })

    expect(withCrlf).not.toContain('\r')
    expect(withCrlf.split('\n')).toHaveLength(clean.split('\n').length)
    expect(withCrlf.split('\n')).toHaveLength(12)

    const [, , , , , , , , purposeLine, , remittanceTextLine, originatorInfoLine] =
      withCrlf.split('\n')
    expect(purposeLine).toBe('G D')
    expect(remittanceTextLine).toBe('Invoice 12345')
    expect(originatorInfoLine).toBe('Thanks a lot')

    const detected = detectDataType(withCrlf)
    expect(detected.type).toBe('epc')
    expect(detected.parsedData.purpose).toBe('G D')
    expect(detected.parsedData.remittanceText).toBe('Invoice 12345')
    expect(detected.parsedData.originatorInfo).toBe('Thanks a lot')
  })

  it('generateVCardData formats full address correctly for vCard 3.0', () => {
    const data = {
      firstName: 'Jane',
      lastName: 'Smith',
      street: '123 Main St',
      city: 'Anytown',
      state: 'CA',
      zipcode: '90210',
      country: 'USA'
    }
    const expectedVCard = `BEGIN:VCARD
VERSION:3.0
N:Smith;Jane;;;
FN:Jane Smith
ADR;TYPE=WORK:;;123 Main St;Anytown;CA;90210;USA
END:VCARD`
    expect(generateVCardData(data)).toBe(expectedVCard)
  })

  it('generateVCardData formats partial address correctly for vCard 2.1', () => {
    const data = {
      firstName: 'Jane',
      lastName: 'Smith',
      city: 'Othertown',
      country: 'Canada',
      version: '2'
    }
    const expectedVCard = `BEGIN:VCARD
VERSION:2.1
N:Smith;Jane;;;
FN:Jane Smith
ADR;WORK:;;;Othertown;;;Canada
END:VCARD`
    expect(generateVCardData(data)).toBe(expectedVCard)
  })

  it('generateVCardData formats address correctly for vCard 4.0', () => {
    const data = {
      firstName: 'Jane',
      lastName: 'Smith',
      street: '456 Side St',
      city: 'Metropolis',
      zipcode: '12345',
      version: '4'
    }
    const expectedVCard = `BEGIN:VCARD
VERSION:4.0
N:Smith;Jane;;;
FN:Jane Smith
ADR;TYPE=work:;;456 Side St;Metropolis;;12345;
END:VCARD`
    expect(generateVCardData(data)).toBe(expectedVCard)
  })

  it('generateVCardData omits ADR field when no address parts are provided', () => {
    const data = {
      firstName: 'Jane',
      lastName: 'Smith',
      email: 'jane@test.com'
      // No address fields
    }
    const expectedVCard = `BEGIN:VCARD
VERSION:3.0
N:Smith;Jane;;;
FN:Jane Smith
EMAIL:jane@test.com
END:VCARD`
    expect(generateVCardData(data)).toBe(expectedVCard)
  })
})

describe('Data Type Detection Functions', () => {
  it('detectDataType identifies plain text', () => {
    const result = detectDataType('Hello World')
    expect(result.type).toBe('text')
    expect(result.parsedData.text).toBe('Hello World')
  })

  it('detectDataType identifies URLs', () => {
    const result = detectDataType('https://example.com')
    expect(result.type).toBe('url')
    expect(result.parsedData.url).toBe('https://example.com')
  })

  it('detectDataType identifies email links', () => {
    const result = detectDataType(
      'mailto:test@example.com?subject=Hello&body=Hi%20there&cc=cc@test.com&bcc=b@test.com'
    )
    expect(result.type).toBe('email')
    expect(result.parsedData.address).toBe('test@example.com')
    expect(result.parsedData.subject).toBe('Hello')
    expect(result.parsedData.body).toBe('Hi there')
    expect(result.parsedData.cc).toBe('cc@test.com')
    expect(result.parsedData.bcc).toBe('b@test.com')
  })

  it('detectDataType identifies email links with multiple CC/BCC addresses', () => {
    const result = detectDataType(
      'mailto:test@example.com?subject=Hello&body=Hi%20there&cc=cc1@test.com,cc2@test.com&bcc=bcc1@test.com,bcc2@test.com'
    )
    expect(result.type).toBe('email')
    expect(result.parsedData.address).toBe('test@example.com')
    expect(result.parsedData.subject).toBe('Hello')
    expect(result.parsedData.body).toBe('Hi there')
    expect(result.parsedData.cc).toBe('cc1@test.com,cc2@test.com')
    expect(result.parsedData.bcc).toBe('bcc1@test.com,bcc2@test.com')
  })

  it('detectDataType identifies phone numbers', () => {
    const result = detectDataType('tel:+123456789')
    expect(result.type).toBe('phone')
    expect(result.parsedData.phone).toBe('+123456789')
  })

  it('detectDataType identifies SMS messages', () => {
    const result1 = detectDataType('SMSTO:+12345:Hello there')
    expect(result1.type).toBe('sms')
    expect(result1.parsedData.phone).toBe('+12345')
    expect(result1.parsedData.message).toBe('Hello there')

    const result2 = detectDataType('sms:+12345?body=Hello%20there')
    expect(result2.type).toBe('sms')
    expect(result2.parsedData.phone).toBe('+12345')
    expect(result2.parsedData.message).toBe('Hello there')
  })

  it('detectDataType identifies WiFi credentials', () => {
    const result = detectDataType('WIFI:T:WPA;S:MyNetwork;P:password123;H:true;;')
    expect(result.type).toBe('wifi')
    expect(result.parsedData.ssid).toBe('MyNetwork')
    expect(result.parsedData.encryption).toBe('WPA')
    expect(result.parsedData.password).toBe('password123')
    expect(result.parsedData.hidden).toBe(true)
  })

  it('detectDataType identifies vCard data', () => {
    const vcard = `BEGIN:VCARD
VERSION:3.0
N:Doe;John;Q.,Public
FN:John Doe
TEL;TYPE=WORK,VOICE:(111) 555-1212
TEL;TYPE=HOME,VOICE:(404) 555-1212
TEL;TYPE=CELL,VOICE:(404) 555-1213
EMAIL:johndoe@example.com
URL:https://www.example.com
ADR;TYPE=HOME:;;42 Plantation St.;Baytown;LA;30314;USA
END:VCARD`

    const result = detectDataType(vcard)
    expect(result.type).toBe('vcard')
    expect(result.parsedData.firstName).toBe('John')
    expect(result.parsedData.lastName).toBe('Doe')
    expect(result.parsedData.phoneWork).toBe('(111) 555-1212')
    expect(result.parsedData.phonePrivate).toBe('(404) 555-1212')
    expect(result.parsedData.phoneMobile).toBe('(404) 555-1213')
    expect(result.parsedData.email).toBe('johndoe@example.com')
    expect(result.parsedData.website).toBe('https://www.example.com')
    expect(result.parsedData.street).toBe('42 Plantation St.')
    expect(result.parsedData.city).toBe('Baytown')
    expect(result.parsedData.state).toBe('LA')
    expect(result.parsedData.zipcode).toBe('30314')
    expect(result.parsedData.country).toBe('USA')
    expect(result.parsedData.version).toBe('3')

    // Test vCard 2.1 detection
    const vcard21 = `BEGIN:VCARD
VERSION:2.1
N:Doe;John;;;
FN:John Doe
TEL;WORK;VOICE:+1234567890
EMAIL;INTERNET:john.doe@example.com
END:VCARD`

    const result21 = detectDataType(vcard21)
    expect(result21.type).toBe('vcard')
    expect(result21.parsedData.firstName).toBe('John')
    expect(result21.parsedData.lastName).toBe('Doe')
    expect(result21.parsedData.phoneWork).toBe('+1234567890')
    expect(result21.parsedData.email).toBe('john.doe@example.com')
    expect(result21.parsedData.version).toBe('2')

    // Test vCard 4.0 detection
    const vcard40 = `BEGIN:VCARD
VERSION:4.0
N:Doe;John;;;
FN:John Doe
TEL;TYPE=work,voice;VALUE=uri:tel:+1234567890
EMAIL;TYPE=work:john.doe@example.com
END:VCARD`

    const result40 = detectDataType(vcard40)
    expect(result40.type).toBe('vcard')
    expect(result40.parsedData.firstName).toBe('John')
    expect(result40.parsedData.lastName).toBe('Doe')
    expect(result40.parsedData.phoneWork).toBe('+1234567890')
    expect(result40.parsedData.email).toBe('john.doe@example.com')
    expect(result40.parsedData.version).toBe('4')
  })

  it('detectDataType identifies geo location data', () => {
    const result = detectDataType('geo:40.7128,-74.0060')
    expect(result.type).toBe('location')
    expect(result.parsedData.latitude).toBe('40.7128')
    expect(result.parsedData.longitude).toBe('-74.0060')
  })

  it('detectDataType identifies calendar events', () => {
    const event = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
SUMMARY:Team Meeting
LOCATION:Conference Room A
DTSTART:20240115T100000Z
DTEND:20240115T110000Z
END:VEVENT
END:VCALENDAR`

    const result = detectDataType(event)
    expect(result.type).toBe('event')
    expect(result.parsedData.title).toBe('Team Meeting')
    expect(result.parsedData.location).toBe('Conference Room A')
    expect(result.parsedData.startTime).toContain('2024-01-15T10:00:00')
    expect(result.parsedData.endTime).toContain('2024-01-15T11:00:00')
  })

  it('detectDataType identifies EPC QR (SEPA payment) data', () => {
    const epc =
      'BCD\n002\n1\nSCT\nDEUTDEFF\nJane Smith\nDE89370400440532013000\nEUR25.00\nGDDS\n\nInvoice 12345'

    const result = detectDataType(epc)
    expect(result.type).toBe('epc')
    expect(result.parsedData.version).toBe('002')
    expect(result.parsedData.bic).toBe('DEUTDEFF')
    expect(result.parsedData.name).toBe('Jane Smith')
    expect(result.parsedData.iban).toBe('DE89370400440532013000')
    expect(result.parsedData.amount).toBe('25.00')
    expect(result.parsedData.purpose).toBe('GDDS')
    expect(result.parsedData.remittanceText).toBe('Invoice 12345')
  })
})

describe('PayNow', () => {
  // Worked example from
  // https://dev.to/kachingqr/how-a-paynow-qr-code-works-the-payload-field-by-field-2h5a
  const publishedExample =
    '00020101021126490009SG.PAYNOW010120210201912345K0301004082026123152040000530370254044.505802SG5914SUNNY DAY KOPI6009Singapore62120108INV-10016304204C'
  const mobileOnly =
    '00020101021126380009SG.PAYNOW010100211+6591234567030115204000053037025802SG5902NA6009Singapore6304B5DB'

  it('reads a code from a generator that also puts the reference in the account field', () => {
    // The layout of https://github.com/xkjyeah/paynow-qr-generator
    const { type, parsedData } = detectDataType(
      '00020101021126490009SG.PAYNOW010100211+6591234567030110507Table 55204000053037025802SG5902NA6009Singapore62110107Table 563044D9B'
    )
    expect(type).toBe('paynow')
    expect(parsedData).toMatchObject({ proxy: '+6591234567', amount: '', reference: 'Table 5' })
  })

  // What the form can't hold would be lost on saving, so these are edited as text.
  it.each([
    ['nothing else', '', true],
    ['the published example', publishedExample, true],
    [
      'the reference only in the account field',
      '00020101021126470009SG.PAYNOW010100211+6591234567030110505INV 95204000053037025802SG5902NA6009Singapore63049CBE',
      true
    ],
    [
      'a second bill detail',
      '00020101021126380009SG.PAYNOW010100211+65912345670301052040000530370254044.505802SG5902NA6009Singapore62190105INV 90706TILL 36304756B',
      false
    ],
    [
      'a merchant category',
      '00020101021126380009SG.PAYNOW010100211+65912345670301052045812530370254044.505802SG5902NA6009Singapore6304C26E',
      false
    ],
    [
      'a time in the expiry date',
      '00020101021126560009SG.PAYNOW010100211+65912345670301004142030123109300052040000530370254044.505802SG5902NA6009Singapore63048033',
      false
    ],
    [
      'another currency',
      '00020101021126380009SG.PAYNOW010100211+65912345670301052040000530384054034.55802SG5902NA6009Singapore63040D29',
      false
    ]
  ])('knows if a code with %s can be edited without losing anything', (_, code, expected) => {
    expect(detectDataType(code || mobileOnly).type).toBe('paynow')
    expect(canEditPayNowData(code || mobileOnly)).toBe(expected)
  })

  it('reads a reference that is only in the account field, and an amount of 0 as none', () => {
    expect(
      detectDataType(
        '00020101021126470009SG.PAYNOW010100211+6591234567030110505INV 95204000053037025802SG5902NA6009Singapore63049CBE'
      ).parsedData.reference
    ).toBe('INV 9')
    expect(
      detectDataType(
        '00020101021126500009SG.PAYNOW010100211+659123456703011040820301231520400005303702540105802SG5902NA6009Singapore63045CEB'
      ).parsedData.amount
    ).toBe('')
  })

  it('generates the published example, checksum included', () => {
    expect(
      generatePayNowData({
        proxyType: 'uen',
        proxy: '201912345K',
        name: 'SUNNY DAY KOPI',
        amount: '4.50',
        amountEditable: false,
        reference: 'INV-1001',
        expiry: '2026-12-31'
      })
    ).toBe(publishedExample)
  })

  it('lets the payer enter the amount when there is none, whatever amountEditable says', () => {
    expect(
      generatePayNowData({ proxyType: 'mobile', proxy: '9123 4567', amountEditable: false })
    ).toBe(mobileOnly)
  })

  it('marks a preset amount as editable when asked to', () => {
    const result = generatePayNowData({
      proxyType: 'mobile',
      proxy: '91234567',
      amount: 12,
      amountEditable: true
    })
    expect(result).toContain('03011')
    expect(result).toContain('540512.00')
  })

  it.each([
    ['mobile', '9123 4567', '+6591234567'],
    ['mobile', '+65 8123-4567', '+6581234567'],
    ['mobile', '6591234567', '+6591234567'],
    ['mobile', '61234567', ''],
    ['mobile', '+60123456789', ''],
    ['uen', ' 201912345k ', '201912345K'],
    ['uen', '53312345A', '53312345A'],
    ['uen', 'T08LL0001A', 'T08LL0001A'],
    ['uen', '201912345KA01', '201912345KA01'],
    ['uen', '12345', ''],
    ['uen', 'HELLOWORLD', ''],
    ['uen', '6591234567', '']
  ] as const)('normalizes the %s "%s" to "%s"', (type, input, expected) => {
    expect(normalizePayNowProxy(type, input)).toBe(expected)
  })

  it('returns an empty string for an invalid mobile number or UEN', () => {
    expect(generatePayNowData({ proxyType: 'mobile', proxy: '123' })).toBe('')
    expect(generatePayNowData({ proxyType: 'uen', proxy: '' })).toBe('')
  })

  it.each([
    [undefined, ''],
    ['', ''],
    [4.5, '4.50'],
    ['12', '12.00'],
    [0, null],
    [-5, null],
    [0.001, null],
    [1.005, null],
    [1e21, null],
    ['12345678901', null]
  ] as const)('normalizes the amount %s to %s', (input, expected) => {
    expect(normalizePayNowAmount(input)).toBe(expected)
  })

  it('returns an empty string for an invalid amount', () => {
    expect(generatePayNowData({ proxyType: 'mobile', proxy: '91234567', amount: -5 })).toBe('')
  })

  it('keeps names and references to 25 plain characters', () => {
    const result = generatePayNowData({
      proxyType: 'uen',
      proxy: '201912345K',
      name: 'Café Ünïque and a very long name',
      reference: 'R'.repeat(30)
    })
    expect(result).toContain('5925Cafe Unique and a very lo6009')
    expect(result).toContain(`62290125${'R'.repeat(25)}6304`)
  })

  it('falls back to NA for a name with no plain characters', () => {
    expect(
      generatePayNowData({ proxyType: 'uen', proxy: '201912345K', name: '阳光咖啡' })
    ).toContain('5902NA')
  })

  it('detectDataType reads a PayNow code back into its fields', () => {
    expect(detectDataType(publishedExample)).toEqual({
      type: 'paynow',
      parsedData: {
        proxyType: 'uen',
        proxy: '201912345K',
        name: 'SUNNY DAY KOPI',
        amount: '4.50',
        amountEditable: false,
        reference: 'INV-1001',
        expiry: '2026-12-31'
      }
    })
  })

  it('detectDataType leaves the placeholder name empty', () => {
    const { type, parsedData } = detectDataType(mobileOnly)
    expect(type).toBe('paynow')
    expect(parsedData.name).toBe('')
    expect(parsedData.proxyType).toBe('mobile')
    expect(parsedData.proxy).toBe('+6591234567')
  })

  it('detectDataType keeps a combined SGQR code as text, so no payment scheme is lost', () => {
    // PayNow (ID 26) next to a second scheme (ID 27), with a valid checksum.
    const combined =
      '00020101021126370009SG.PAYNOW010120210201912345K0301127240011COM.EXAMPLE0105123455204000053037025802SG5902NA6009Singapore6304299D'
    expect(detectDataType(combined)).toEqual({ type: 'text', parsedData: { text: combined } })
  })

  it('detectDataType keeps a PayNow code with a wrong checksum as text', () => {
    expect(detectDataType(publishedExample.replace('4.50', '9.50')).type).toBe('text')
  })
})

describe('Escape Functions', () => {
  describe('escapeVCard', () => {
    it('escapes special characters for vCard format', () => {
      expect(escapeVCard('Hello, World')).toBe('Hello\\, World')
      expect(escapeVCard('Name;Surname')).toBe('Name\\;Surname')
      expect(escapeVCard('Back\\slash')).toBe('Back\\\\slash')
      expect(escapeVCard('')).toBe('')
    })

    it('handles multiple special characters', () => {
      expect(escapeVCard('Test,;\\')).toBe('Test\\,\\;\\\\')
    })

    it('preserves non-special characters', () => {
      expect(escapeVCard('Hello World')).toBe('Hello World')
      expect(escapeVCard('12345')).toBe('12345')
      expect(escapeVCard('test@example.com')).toBe('test@example.com')
    })
  })

  describe('escapeWiFi', () => {
    it('escapes special characters for WiFi format', () => {
      expect(escapeWiFi('Network;Name')).toBe('Network\\;Name')
      expect(escapeWiFi('Password:123')).toBe('Password\\:123')
      expect(escapeWiFi('Test,Comma')).toBe('Test\\,Comma')
      expect(escapeWiFi('"Quoted"')).toBe('\\"Quoted\\"')
      expect(escapeWiFi("Single'Quote")).toBe("Single\\'Quote")
      expect(escapeWiFi('Back\\slash')).toBe('Back\\\\slash')
      expect(escapeWiFi('')).toBe('')
    })

    it('handles multiple special characters', () => {
      expect(escapeWiFi('Test;,:"\'\\')).toBe('Test\\;\\,\\:\\"\\\'\\\\')
    })

    it('preserves non-special characters', () => {
      expect(escapeWiFi('MyNetwork')).toBe('MyNetwork')
      expect(escapeWiFi('12345')).toBe('12345')
      expect(escapeWiFi('test@example.com')).toBe('test@example.com')
    })
  })

  describe('escapeICal', () => {
    it('escapes special characters for iCalendar format', () => {
      expect(escapeICal('Event,Name')).toBe('Event\\,Name')
      expect(escapeICal('Location;Room')).toBe('Location\\;Room')
      expect(escapeICal('Back\\slash')).toBe('Back\\\\slash')
      expect(escapeICal('')).toBe('')
    })

    it('handles multiple special characters', () => {
      expect(escapeICal('Test,;\\')).toBe('Test\\,\\;\\\\')
    })

    it('preserves non-special characters', () => {
      expect(escapeICal('Meeting')).toBe('Meeting')
      expect(escapeICal('12345')).toBe('12345')
      expect(escapeICal('test@example.com')).toBe('test@example.com')
    })
  })
})

describe('vCard notes', () => {
  it('escapes line breaks and special characters, and reads them back', () => {
    const note = 'Designer; accessibility, i18n\nAsk me about QR codes'
    const vcard = generateVCardData({ firstName: 'Jane', note, version: '3' })
    expect(vcard).toContain(String.raw`NOTE:Designer\; accessibility\, i18n\nAsk me about QR codes`)
    expect(detectDataType(vcard).parsedData.note).toBe(note)
  })
})

describe('Saving, reopening and saving a data template', () => {
  const special = String.raw`a;b,c:d"e'f\g\n;`

  it.each([
    { ssid: 'Home', encryption: 'WPA' as const, password: 'pa;ss', hidden: false },
    { ssid: special, encryption: 'WPA' as const, password: special, hidden: true },
    { ssid: 'T:WEP;H:true;P:x', encryption: 'WEP' as const, password: 'S:y;', hidden: false },
    { ssid: special, encryption: 'nopass' as const, hidden: true }
  ])('keeps WiFi $ssid with $encryption', (wifi) => {
    const code = generateWifiData(wifi)
    const { type, parsedData } = detectDataType(code)
    expect(type).toBe('wifi')
    expect(parsedData).toEqual({ password: '', ...wifi })
    expect(generateWifiData(parsedData as typeof wifi)).toBe(code)
  })

  it.each(['Meet at 10:30 by the gate', 'https://example.com:8080/a', 'Two\nlines: here ', ''])(
    'keeps the SMS message "%s"',
    (message) => {
      const code = generateSmsData({ phone: '+12345', message })
      const { type, parsedData } = detectDataType(code)
      expect(type).toBe('sms')
      expect(parsedData).toEqual({ phone: '+12345', message })
    }
  )

  it.each(['2', '3', '4'])('keeps every field of a vCard, version %s', (version) => {
    const fields = [
      'firstName',
      'lastName',
      'org',
      'position',
      'phoneWork',
      'phonePrivate',
      'phoneMobile',
      'email',
      'website',
      'street',
      'city',
      'state',
      'zipcode',
      'country',
      'note'
    ]
    const contact = Object.fromEntries(fields.map((field) => [field, `${field} ${special} `]))
    const code = generateVCardData({ ...contact, version })
    const { type, parsedData } = detectDataType(code)
    expect(type).toBe('vcard')
    expect(parsedData).toEqual({ ...contact, version })
    expect(generateVCardData(parsedData)).toBe(code)
  })

  it('keeps a name that is only a space', () => {
    const code = generateVCardData({ firstName: ' ' })
    expect(generateVCardData(detectDataType(code).parsedData)).toBe(code)
  })

  it('keeps the city when the street has a semicolon', () => {
    const code = generateVCardData({ street: '1 Main St; Apt 4', city: 'Toronto' })
    const { parsedData } = detectDataType(code)
    expect(parsedData.street).toBe('1 Main St; Apt 4')
    expect(parsedData.city).toBe('Toronto')
  })

  it.each([
    ['Lunch, then a walk', '1 Main St, Apt 4'],
    [special, special],
    ['Party, location: my place; DTSTART: 8', 'Room 2'],
    ['Bring SUMMARY:x and LOCATION:y', '']
  ])('keeps the event "%s" at "%s"', (title, location) => {
    const withoutStamp = (code: string) => code.replace(/^DTSTAMP:.*$/m, '')
    const code = generateEventData({
      title,
      location,
      startTime: '2026-07-01T09:30',
      endTime: '2026-07-01T23:45'
    })
    const { type, parsedData } = detectDataType(code)
    const form = {
      title: parsedData.title as string,
      location: (parsedData.location as string) ?? '',
      startTime: formatDateTimeLocal(parsedData.startTime as string),
      endTime: formatDateTimeLocal(parsedData.endTime as string)
    }
    expect(type).toBe('event')
    expect(form).toEqual({
      title,
      location,
      startTime: '2026-07-01T09:30',
      endTime: '2026-07-01T23:45'
    })
    expect(withoutStamp(generateEventData(form))).toBe(withoutStamp(code))
  })

  it('reads codes that other apps write a little differently', () => {
    expect(detectDataType('wifi: t:wpa;s:Home;p:secret;h:TRUE;S:Other;;').parsedData).toEqual({
      ssid: 'Home',
      encryption: 'WPA',
      password: 'secret',
      hidden: true
    })
    expect(detectDataType('WIFI:S:Cafe;H:false;;').parsedData).toEqual({
      ssid: 'Cafe',
      encryption: 'nopass',
      password: '',
      hidden: false
    })

    const named = detectDataType('BEGIN:VCARD\nVERSION:3.0\nFN: Jane Doe\\, PhD \nEND:VCARD')
    expect(named.parsedData.firstName).toBe('Jane')
    expect(named.parsedData.lastName).toBe('Doe, PhD')

    const unnamed = detectDataType('BEGIN:VCARD\nVERSION:3.0\nN: ; ;;;\nFN:Jane Doe\nEND:VCARD')
    expect(unnamed.parsedData.firstName).toBe('Jane')
    expect(unnamed.parsedData.lastName).toBe('Doe')

    expect(detectDataType('SMSTO:+12345\r\n').parsedData.phone).toBe('+12345')
    expect(detectDataType('WIFI:S:Home;T:WPA;P:abc\n').parsedData.password).toBe('abc')

    const event = detectDataType(
      'BEGIN:VEVENT\r\nDESCRIPTION:SUMMARY:no DTEND:no\r\nSUMMARY:Yes\r\nDTEND:20240115T110000Z\r\nEND:VEVENT'
    )
    expect(event.parsedData.title).toBe('Yes')
    expect(event.parsedData.endTime).toBe('2024-01-15T11:00:00Z')

    const indented = detectDataType(
      'BEGIN:VEVENT\n  SUMMARY:Lunch\n\tLOCATION:Cafe\n  DTSTART:20240115T100000Z\n  DTEND:20240115T110000Z\nEND:VEVENT'
    )
    expect(indented.parsedData).toEqual({
      title: 'Lunch',
      location: 'Cafe',
      startTime: '2024-01-15T10:00:00Z',
      endTime: '2024-01-15T11:00:00Z'
    })

    const phone = detectDataType('BEGIN:VCARD\nVERSION:4.0\nTEL;TYPE=work: tel:+123\nEND:VCARD')
    expect(phone.parsedData.phoneWork).toBe('+123')
  })

  it('reads an escaped line break as a space in a field with a single line', () => {
    const vcard = 'BEGIN:VCARD\nVERSION:3.0\nORG:Example\\nInc.\nEND:VCARD'
    expect(detectDataType(vcard).parsedData.org).toBe('Example Inc.')
    const vcard21 = 'BEGIN:VCARD\nVERSION:2.1\nORG:C:\\new\nEND:VCARD'
    expect(detectDataType(vcard21).parsedData.org).toBe('C:\\new')
  })
})

describe('formatDateTimeLocal', () => {
  it('keeps the same moment, with seconds only when there are any', () => {
    expect(formatDateTimeLocal(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02T03:04')
    expect(formatDateTimeLocal(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02T03:04:05')
    const utc = '2026-07-01T23:30:00Z'
    expect(new Date(formatDateTimeLocal(utc)).getTime()).toBe(new Date(utc).getTime())
  })

  it('pads early years and returns an empty string for an invalid date', () => {
    expect(formatDateTimeLocal('0900-01-02T03:04')).toBe('0900-01-02T03:04')
    expect(formatDateTimeLocal('')).toBe('')
    expect(formatDateTimeLocal('20260101')).toBe('')
  })
})
