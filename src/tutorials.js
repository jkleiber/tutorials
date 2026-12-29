// Every tutorial, in reading order. The home page and the previous/next links
// are generated from this list; entries whose page doesn't exist yet are skipped.
// The title image is `src/img/<slug>.svg` unless `image` says otherwise.
export const sections = [
  {
    title: 'Feedback control',
    tutorials: [
      {
        slug: 'pid-control',
        title: 'PID Control',
        summary: 'Learn about PID Controllers',
        image: 'pid-title-image.png',
      },
    ],
  },
  {
    title: 'How arms move',
    tutorials: [
      {
        slug: 'coordinate-frames',
        title: 'Coordinate Frames and Rigid Transforms',
        summary: 'How do you describe where one part of a robot is, as seen from another?',
      },
      {
        slug: 'forward-kinematics',
        title: 'Forward Kinematics',
        summary: 'If you know every joint angle, where is the gripper?',
      },
      {
        slug: 'jacobians',
        title: 'Jacobians and Gradients',
        summary:
          'If a joint moves a little, how does the gripper, or the gap to an obstacle, change?',
      },
    ],
  },
  {
    title: 'Forces and motors',
    tutorials: [
      {
        slug: 'inverse-dynamics',
        title: 'Inverse Dynamics',
        summary: 'How much torque does each joint need to make a motion happen?',
      },
      {
        slug: 'dc-motors',
        title: 'DC Motor Model and Gearing',
        summary: 'Can this motor actually do that, and will it brown out the robot?',
      },
    ],
  },
  {
    title: 'Describing motion',
    tutorials: [
      {
        slug: 'motion-profiles',
        title: 'Motion Profiles',
        summary: 'How do you get from A to B quickly, without asking for the impossible?',
      },
      {
        slug: 'b-splines',
        title: 'B-Splines',
        summary: 'How do you describe a smooth motion with just a few numbers?',
      },
    ],
  },
  {
    title: 'Avoiding collisions',
    tutorials: [
      {
        slug: 'collision-shapes',
        title: 'Collision Shapes and Signed Distance',
        summary: 'How far is the robot from hitting something, and which way is out?',
      },
      {
        slug: 'gjk',
        title: 'The GJK Distance Algorithm',
        summary: 'How can one algorithm measure the distance between any two convex shapes?',
      },
      {
        slug: 'continuous-collision',
        title: 'Continuous Collision Checking',
        summary: 'The arm is clear in every frame you checked. Is it safe?',
      },
    ],
  },
  {
    title: 'Finding a path',
    tutorials: [
      {
        slug: 'configuration-space',
        title: 'Configuration Space',
        summary: 'Why does planning for an arm look so different from planning on a map?',
      },
      {
        slug: 'rrt-connect',
        title: 'RRT-Connect Path Search',
        summary: 'How do you find a way round obstacles without trying every pose?',
      },
    ],
  },
  {
    title: 'Optimizing a motion',
    tutorials: [
      {
        slug: 'gauss-newton',
        title: 'Least Squares and Gauss-Newton',
        summary: 'How does a computer improve a guess, step by step?',
      },
      {
        slug: 'augmented-lagrangian',
        title: 'Constraints and the Augmented Lagrangian',
        summary: 'How do you make an optimizer respect limits instead of just preferring to?',
      },
      {
        slug: 'banded-systems',
        title: 'Banded Linear Systems and Cholesky',
        summary: 'Why can a planner solve for hundreds of unknowns so quickly?',
      },
      {
        slug: 'trajectory-optimization',
        title: 'Trajectory Optimization',
        summary: 'How do all of these fit together to plan a fast and safe motion?',
      },
    ],
  },
];
