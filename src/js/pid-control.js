import './site.js';
import 'katex/dist/katex.min.css';
import { setupDemo } from './demo.js';
import { bangBangController, pidController } from './simulation.js';

setupDemo(document.getElementById('bang-bang-demo'), {
  controlNames: ['Control'],
  createController: bangBangController,
});

setupDemo(document.getElementById('pid-demo'), {
  controlNames: ['PID Control', 'P', 'I', 'D'],
  createController: pidController,
});
