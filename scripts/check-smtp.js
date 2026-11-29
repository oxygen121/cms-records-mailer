import 'dotenv/config'
import {verifySmtp} from '../src/services/mailer.js'
try {await verifySmtp();console.log('SMTP connection, TLS and authentication verified');process.exit(0)}catch(e){console.error('SMTP verification failed:',e.code||e.message);process.exit(1)}
