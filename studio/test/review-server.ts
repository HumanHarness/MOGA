// On a real page (`--target web`) the page's own origin is the test's: the Studio asks the one the tests serve.
import process from 'process';
import { server } from '../api';

server.set(process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790');
